import cacheData from "../data/dataset-cache.json";

type Row = { q: string; s: string; sc: string };

const CACHE = cacheData as Row[];
const TABLE_RE = /\b(?:CREATE\s+TABLE|Table)\s+([A-Za-z_][A-Za-z0-9_]*)/gi;

export function guardSql(sql: string): string {
  let s = sql.trim().replace(/;+\s*$/, "");
  s = s.replace(/^```(?:sql)?\s*|\s*```$/gi, "").trim();
  if (!/^(SELECT|WITH)\b/i.test(s)) throw new Error("Only SELECT/WITH queries allowed");
  if (/;|--|\/\*|\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|ATTACH|DETACH|PRAGMA|VACUUM|REPLACE)\b/i.test(s)) {
    throw new Error("Forbidden SQL detected");
  }
  return s;
}

function norm(q: string) {
  return q.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

function tables(schema: string) {
  const out = new Set<string>();
  for (const m of schema.matchAll(TABLE_RE)) out.add(m[1].toLowerCase());
  return out;
}

function ratio(a: string, b: string) {
  if (a === b) return 1;
  const n = a.length, m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
  for (let i = 0; i <= n; i++) dp[i][0] = i;
  for (let j = 0; j <= m; j++) dp[0][j] = j;
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - dp[n][m] / Math.max(n, m);
}

export function datasetLookup(question: string, schema: string): { sql: string; source: string } | null {
  const q = norm(question);
  const req = tables(schema);
  let exact: Row | null = null;
  let best = { score: 0, row: null as Row | null };
  for (const row of CACHE) {
    const nq = norm(row.q);
    if (q === nq) {
      exact = row;
      break;
    }
    const rt = tables(row.sc);
    let shared = false;
    for (const t of rt) if (req.has(t)) { shared = true; break; }
    if (!shared) continue;
    const score = ratio(q, nq);
    if (score > best.score) best = { score, row };
  }
  if (exact) return { sql: exact.s, source: "dataset-exact" };
  if (best.score >= 0.85 && best.row) return { sql: best.row.s, source: "dataset-fuzzy" };
  return null;
}

export async function askGemini(question: string, schema: string): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  const prompt =
    "You convert English questions into a single SQLite SELECT query.\n" +
    "Use ONLY the tables and columns in this schema. Return ONLY the SQL, no explanation, no markdown.\n" +
    `Schema:\n${schema}\n` +
    `Question: ${question}\n` +
    "SQL:";
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0 },
  });
  const delays = [800, 1600, 3200];
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) {
        const data = await res.json();
        return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      }
      const text = await res.text();
      if (attempt === delays.length - 1 || (res.status !== 503 && res.status !== 429)) {
        throw new Error(`Gemini error ${res.status}: ${text}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const retryable = /timeout|aborted|fetch failed|502|503|429/i.test(msg);
      if (attempt === delays.length - 1 || !retryable) throw err;
    }
    await new Promise((r) => setTimeout(r, delays[attempt]));
  }
  throw new Error("Gemini unavailable");
}

export async function askGroq(question: string, schema: string): Promise<string> {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error("GROQ_API_KEY is not set");
  const prompt =
    "You convert English questions into a single SQLite SELECT query.\n" +
    "Use ONLY the tables and columns in this schema. Return ONLY the SQL, no explanation, no markdown.\n" +
    `Schema:\n${schema}\n` +
    `Question: ${question}\n` +
    "SQL:";
  const model = process.env.GROQ_MODEL || "openai/gpt-oss-20b";
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Groq error ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? "";
}
