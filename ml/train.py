import json, os, random
from pathlib import Path
from datasets import Dataset
from transformers import (
    AutoTokenizer, AutoModelForSeq2SeqLM,
    DataCollatorForSeq2Seq, TrainingArguments, Trainer, TrainerCallback,
)

PREFIX = "translate English to SQL: "
BASE = Path(__file__).parent
DATA = BASE / "data"

if (DATA / "train.json").exists():
    train_rows = json.loads((DATA / "train.json").read_text(encoding="utf-8"))
    val_rows = json.loads((DATA / "val.json").read_text(encoding="utf-8"))
    print("Using Spider data:", len(train_rows), "train /", len(val_rows), "val")
else:
    raw = json.loads((BASE / "demo_dataset.json").read_text(encoding="utf-8"))
    rows = [{"question": q, "sql": s, "schema": raw["schema"]} for q, s in raw["examples"]]
    random.Random(42).shuffle(rows)
    split = int(len(rows) * 0.9)
    train_rows, val_rows = rows[:split], rows[split:]

limit = int(os.getenv("MAX_ROWS", "0"))
if limit:
    train_rows = train_rows[:limit]
val_rows = val_rows[:50]
epochs = int(os.getenv("EPOCHS", "3"))

import torch
torch.set_num_threads(2)

tok = AutoTokenizer.from_pretrained("t5-small")
model = AutoModelForSeq2SeqLM.from_pretrained("t5-small")
model.config.use_cache = False
model.get_input_embeddings().weight.requires_grad_(False)


def encode(items):
    x = tok([PREFIX + r["schema"][:300] + " | " + r["question"] for r in items],
            max_length=192, truncation=True, padding="max_length")
    y = tok([r["sql"] for r in items], max_length=64, truncation=True, padding="max_length")["input_ids"]
    x["labels"] = [[-100 if t == tok.pad_token_id else t for t in seq] for seq in y]
    return Dataset.from_dict(x)


class SaveModelCallback(TrainerCallback):
    def on_epoch_end(self, args, state, control, model=None, **kwargs):
        folder = BASE / "model"
        folder.mkdir(exist_ok=True)
        model.save_pretrained(folder)
        tok.save_pretrained(folder)
        print("Epoch saved to", folder, flush=True)


args = TrainingArguments(
    output_dir="ml/checkpoints",
    num_train_epochs=epochs,
    per_device_train_batch_size=1,
    gradient_accumulation_steps=2,
    dataloader_pin_memory=False,
    learning_rate=3e-4,
    eval_strategy="no",
    save_strategy="no",
    logging_steps=50,
    report_to="none",
)
Trainer(
    model=model, args=args,
    train_dataset=encode(train_rows), eval_dataset=encode(val_rows),
    data_collator=DataCollatorForSeq2Seq(tok, model=model),
    callbacks=[SaveModelCallback()],
).train()

out = BASE / "model"
out.mkdir(exist_ok=True)
model.save_pretrained(out)
tok.save_pretrained(out)
print("Saved model to", out)
