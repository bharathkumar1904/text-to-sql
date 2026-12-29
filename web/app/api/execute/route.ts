import { NextRequest, NextResponse } from "next/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import { guardSql } from "../../../lib/sql";

let dbBytes: Buffer | null = null;
let sqlPromise: Promise<SqlJsStatic> | null = null;

function init() {
  if (!sqlPromise) {
    sqlPromise = (async () => {
      const buf = readFileSync(path.join(process.cwd(), "public", "sql-wasm.wasm"));
      const wasmBinary = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
      return initSqlJs({ wasmBinary });
    })();
  }
  return sqlPromise;
}

export async function POST(req: NextRequest) {
  let body: { sql?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
  }
  let sql: string;
  try {
    sql = guardSql(String(body.sql ?? ""));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Invalid SQL" }, { status: 400 });
  }
  try {
    if (!dbBytes) dbBytes = readFileSync(path.join(process.cwd(), "data", "demo.db"));
    const SQL = await init();
    const db = new SQL.Database(dbBytes);
    try {
      const res = db.exec(sql);
      if (!res.length) return NextResponse.json({ columns: [], rows: [] });
      return NextResponse.json({ columns: res[0].columns, rows: res[0].values.slice(0, 100) });
    } finally {
      db.close();
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const friendly = /no such (column|table)/i.test(raw)
      ? `SQL does not match the bundled demo database: ${raw}`
      : `Execution failed: ${raw}`;
    return NextResponse.json({ error: friendly }, { status: 400 });
  }
}
