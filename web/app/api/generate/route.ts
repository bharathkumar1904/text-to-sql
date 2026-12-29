import { NextRequest, NextResponse } from "next/server";
import { askGemini, askGroq, datasetLookup, guardSql } from "../../../lib/sql";

const hits = new Map<string, number[]>();

function rateLimited(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > 20;
}

export const maxDuration = 90;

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
    let source = hit?.source ?? "gemini";
    if (!sql) {
      try {
        sql = await askGemini(question, schema);
      } catch (gemErr) {
        if (!process.env.GROQ_API_KEY) throw gemErr;
        sql = await askGroq(question, schema);
        source = "groq";
      }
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
    const msg = err instanceof Error ? err.message : "Request failed";
    const status = /Gemini|timeout|aborted|502|503|429/i.test(msg) ? 502 : 400;
    const message = /503|high demand|UNAVAILABLE/i.test(msg)
      ? "Gemini is temporarily busy (503). Add a free GROQ_API_KEY in Vercel for automatic fallback, or try an example question (cached instantly)."
      : /429|quota|RESOURCE_EXHAUSTED/i.test(msg)
        ? "Gemini free-tier quota exceeded (429). Retry after the daily reset or enable billing in Google AI Studio."
        : /timeout|aborted/i.test(msg)
          ? "Model request timed out. Please retry."
          : msg;
    return NextResponse.json({ error: message }, { status });
  }
}
