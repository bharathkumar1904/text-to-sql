import { NextRequest, NextResponse } from "next/server";

const ML_URL = process.env.ML_SERVICE_URL!;
const KEY = process.env.ML_API_KEY!;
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

  const headers = { "Content-Type": "application/json", "X-API-Key": KEY };
  try {
    const gen = await fetch(`${ML_URL}/generate`, {
      method: "POST",
      headers,
      body: JSON.stringify({ question, schema }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!gen.ok) return NextResponse.json({ error: await gen.text() }, { status: gen.status });
    const { sql, source } = await gen.json();
    let result = null;
    if (body.execute) {
      const ex = await fetch(`${ML_URL}/execute`, {
        method: "POST",
        headers,
        body: JSON.stringify({ sql }),
        signal: AbortSignal.timeout(10_000),
      });
      if (ex.ok) result = await ex.json();
      else result = { error: (await ex.json()).detail ?? "Execution failed" };
    }
    return NextResponse.json({ sql, source, result });
  } catch {
    return NextResponse.json({ error: "ML service unavailable" }, { status: 502 });
  }
}
