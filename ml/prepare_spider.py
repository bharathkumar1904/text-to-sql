import json
from pathlib import Path

RAW = Path(__file__).parent / "raw" / "spider"
OUT = Path(__file__).parent / "data"
OUT.mkdir(parents=True, exist_ok=True)

tables = json.loads((RAW / "tables.json").read_text(encoding="utf-8"))
schemas = {}
for t in tables:
    names = t.get("table_names_original") or t["table_names"]
    cols = t.get("column_names_original") or t["column_names"]
    per = {i: [] for i in range(len(names))}
    for tidx, cname in cols:
        if tidx >= 0:
            per[tidx].append(cname)
    schemas[t["db_id"]] = "; ".join(
        f"CREATE TABLE {names[i]} ({', '.join(per[i])})" for i in range(len(names))
    )


def load(fnames):
    out = []
    for fname in fnames:
        for r in json.loads((RAW / fname).read_text(encoding="utf-8")):
            db = r["db_id"]
            if db not in schemas:
                continue
            out.append({
                "question": r["question"].strip(),
                "sql": r["query"].strip().rstrip(";"),
                "schema": schemas[db],
                "db_id": db,
            })
    return out


for name, fnames in [("train", ["train_spider.json", "train_others.json"]), ("val", ["dev.json"])]:
    part = load(fnames)
    (OUT / f"{name}.json").write_text(json.dumps(part), encoding="utf-8")
    print(name, len(part))
