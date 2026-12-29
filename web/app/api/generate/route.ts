import { NextRequest, NextResponse } from "next/server";
import { askGroq, datasetLookup, guardSql } from "../../../lib/sql";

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
    const source = hit?.source ?? "groq";
    const sql = hit?.sql ?? (await askGroq(question, schema));
    const clean = guardSql(sql);
    let result = null;
    if (body.execute) {
      const execUrl = new URL("/api/execute", req.url);
      const execBody = JSON.stringify({ sql: clean });
      let lastErr = "Execution failed";
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const ex = await fetch(execUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: execBody,
          });
          const exData = await ex.json();
          if (ex.ok) {
            result = exData;
            break;
          }
          lastErr = typeof exData.error === "string" ? exData.error : JSON.stringify(exData.error ?? `Execution failed (${ex.status})`);
        } catch (err) {
          lastErr = err instanceof Error ? err.message : "Execution failed";
        }
        if (attempt === 0) await new Promise((r) => setTimeout(r, 300));
      }
      if (!result) result = { columns: [], rows: [], error: lastErr };
    }
    return NextResponse.json({ sql: clean, source, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Request failed";
    const status = /Groq|GROQ_API_KEY|timeout|aborted|502|503|429/i.test(msg) ? 502 : 400;
    const message = /GROQ_API_KEY is not set/i.test(msg)
      ? "GROQ_API_KEY is not set. Add your free Groq key in Vercel Environment Variables."
      : /503|high demand|UNAVAILABLE/i.test(msg)
        ? "Groq is temporarily busy (503). Please retry in a few seconds, or try an example question (cached instantly)."
        : /429|quota|RESOURCE_EXHAUSTED/i.test(msg)
          ? "Groq free-tier quota exceeded (429). Retry in a minute or try an example question."
          : /timeout|aborted/i.test(msg)
            ? "Model request timed out. Please retry."
            : msg;
    return NextResponse.json({ error: message }, { status });
  }
}
