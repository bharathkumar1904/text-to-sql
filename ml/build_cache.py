import json
from pathlib import Path

BASE = Path(__file__).parent
WEB = BASE.parent / "web"
DATA = BASE / "data"

rows = []


def add(q, s, sc):
    q, s, sc = str(q).strip(), str(s).strip(), str(sc).strip()
    if q and s:
        rows.append({"q": q, "s": s, "sc": sc[:220]})


demo = json.loads((BASE / "demo_dataset.json").read_text(encoding="utf-8"))
for q, s in demo["examples"]:
    add(q, s, demo["schema"])

sources = [DATA / "train.json", DATA / "val.json"] + sorted(DATA.glob("extra_*.json"))
for path in sources:
    if not path.exists():
        continue
    for r in json.loads(path.read_text(encoding="utf-8")):
        add(r.get("q") or r.get("question"), r.get("s") or r.get("sql"), r.get("sc") or r.get("schema", ""))

out = WEB / "data" / "dataset-cache.json"
out.write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("Wrote", len(rows), "rows to", out, "-", round(out.stat().st_size / 1e6, 2), "MB")
