import { NextRequest, NextResponse } from "next/server";
import { askGemini, datasetLookup, guardSql } from "../../../lib/sql";

const hits = new Map<string, number[]>();

function rateLimited(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > 20;
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0] ?? "local";
  if (rateLimited(ip)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });

  let body: { question?: string; schema?: string; execute?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
  }
  const question = body.question?.trim() ?? "";
  const schema = body.schema?.trim() ?? "";
  if (!question || question.length > 500 || !schema || schema.length > 3000) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  try {
    const hit = datasetLookup(question, schema);
    let sql = hit?.sql;
    const source = hit?.source ?? "gemini";
    if (!sql) {
      sql = await askGemini(question, schema);
    }
    const clean = guardSql(sql);
    let result = null;
    if (body.execute) {
      const ex = await fetch(new URL("/api/execute", req.url), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sql: clean }),
      });
      result = await ex.json();
    }
    return NextResponse.json({ sql: clean, source, result });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Request failed" }, { status: 400 });
  }
}
