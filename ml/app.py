import os, re, sqlite3, hmac, json, difflib
from pathlib import Path
from urllib.request import Request, urlopen
from fastapi import FastAPI, Depends, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

API_KEY = os.getenv("ML_API_KEY", "dev-secret-change-me")
BASE = Path(__file__).parent
DB_PATH = BASE.parent / "db" / "demo.db"
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-20b")
GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"

app = FastAPI(title="Text-to-SQL API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["POST", "GET"],
    allow_headers=["Content-Type", "X-API-Key"],
)


def load_cache():
    rows = []
    demo = BASE / "demo_dataset.json"
    if demo.exists():
        data = json.loads(demo.read_text(encoding="utf-8"))
        for q, s in data["examples"]:
            rows.append({"question": q, "sql": s, "schema": data["schema"], "db_id": "demo"})
    for name in ("train.json", "val.json"):
        p = BASE / "data" / name
        if p.exists():
            rows.extend(json.loads(p.read_text(encoding="utf-8")))
    return rows


CACHE = load_cache()


def norm(q: str) -> str:
    return re.sub(r"[^a-z0-9 ]", " ", q.lower()).strip()


NORM_CACHE = [(norm(r["question"]), r) for r in CACHE]
TABLE_RE = re.compile(r"\b(?:CREATE\s+TABLE|Table)\s+([A-Za-z_][A-Za-z0-9_]*)", re.I)


def dataset_lookup(question: str, schema: str):
    q = norm(question)
    req_tables = {t.lower() for t in TABLE_RE.findall(schema)}
    exact = None
    best = (0.0, None)
    for nq, row in NORM_CACHE:
        if q == nq:
            exact = row
            break
        tables = {t.lower() for t in TABLE_RE.findall(row["schema"])}
        if not (tables & req_tables):
            continue
        score = difflib.SequenceMatcher(None, q, nq).ratio()
        if score > best[0]:
            best = (score, row)
    if exact:
        return exact["sql"], "dataset-exact"
    if best[0] >= 0.85:
        return best[1]["sql"], "dataset-fuzzy"
    return None, None


def require_key(x_api_key: str = Header(default="")):
    if not hmac.compare_digest(x_api_key, API_KEY):
        raise HTTPException(status_code=401, detail="Invalid API key")


class GenerateRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    schema: str = Field(min_length=1, max_length=3000)


def guard_sql(sql: str) -> str:
    sql = sql.strip().rstrip(";").strip()
    sql = re.sub(r"^```(?:sql)?\s*|\s*```$", "", sql, flags=re.I).strip()
    if not re.match(r"^(SELECT|WITH)\b", sql, re.I):
        raise HTTPException(400, "Only SELECT/WITH queries allowed")
    if re.search(r"(;|--|/\*|\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|ATTACH|DETACH|PRAGMA|VACUUM|REPLACE)\b)", sql, re.I):
        raise HTTPException(400, "Forbidden SQL detected")
    return sql


def ask_groq(question: str, schema: str) -> str:
    if not GROQ_API_KEY:
        raise HTTPException(502, "GROQ_API_KEY is not set")
    prompt = (
        "You convert English questions into a single SQLite SELECT query.\n"
        "Use ONLY the tables and columns in this schema. Return ONLY the SQL, no explanation, no markdown.\n"
        f"Schema:\n{schema}\n"
        f"Question: {question}\n"
        "SQL:"
    )
    payload = json.dumps({
        "model": GROQ_MODEL,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0,
    }).encode("utf-8")
    try:
        req = Request(GROQ_URL, data=payload, headers={
            "Content-Type": "application/json", "Authorization": f"Bearer {GROQ_API_KEY}"
        }, method="POST")
        with urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data["choices"][0]["message"]["content"]
    except Exception as e:
        raise HTTPException(502, f"Groq error: {e}")


@app.get("/health")
def health():
    return {"status": "ok", "dataset_rows": len(CACHE),
            "groq_configured": bool(GROQ_API_KEY), "groq_model": GROQ_MODEL}


@app.post("/generate", dependencies=[Depends(require_key)])
def generate(req: GenerateRequest):
    sql, source = dataset_lookup(req.question, req.schema)
    if sql is None:
        sql = ask_groq(req.question, req.schema)
        source = "groq"
    return {"sql": guard_sql(sql), "source": source}


@app.post("/execute", dependencies=[Depends(require_key)])
def execute(body: dict):
    sql = guard_sql(str(body.get("sql", "")))
    conn = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True)
    try:
        cur = conn.execute(sql)
        cols = [d[0] for d in cur.description] if cur.description else []
        return {"columns": cols, "rows": cur.fetchall()[:100]}
    except Exception as e:
        raise HTTPException(400, str(e))
    finally:
        conn.close()
