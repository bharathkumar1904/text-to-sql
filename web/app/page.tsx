"use client";

import { useState } from "react";

const DEFAULT_SCHEMA = `Table students(id INTEGER, name TEXT, age INTEGER, major TEXT, gpa REAL)
Table courses(id INTEGER, title TEXT, credits INTEGER, department TEXT)
Table enrollments(id INTEGER, student_id INTEGER, course_id INTEGER, grade TEXT)`;

const EXAMPLES = [
  "List all students",
  "Find students with GPA above 3.5",
  "Show names of students older than 20",
  "List course titles with 3 credits",
];

type Result = { columns: string[]; rows: (string | number | null)[][] } | null;

export default function Home() {
  const [question, setQuestion] = useState("");
  const [schema, setSchema] = useState(DEFAULT_SCHEMA);
  const [sql, setSql] = useState("");
  const [source, setSource] = useState("");
  const [result, setResult] = useState<Result>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function run(e: React.FormEvent, execute: boolean) {
    e.preventDefault();
    setError(""); setSql(""); setSource(""); setResult(null); setLoading(true);
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, schema, execute }),
      });
      const data = await res.json();
      const errText = (v: unknown) => (typeof v === "string" ? v : v ? JSON.stringify(v) : "");
      if (!res.ok) throw new Error(errText(data.error) || `Request failed (${res.status})`);
      setSql(data.sql);
      setSource(data.source ?? "");
      if (data.result) {
        if (data.result.error) throw new Error(errText(data.result.error));
        setResult(data.result);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative min-h-screen px-6 py-10 md:px-12">
      <div className="aurora" />
      <main className="mx-auto max-w-5xl">
        <header className="mb-10 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.3em] text-indigo-300">QueryCraft</p>
            <h1 className="mt-2 text-4xl font-bold tracking-tight md:text-5xl">
              Ask your database <span className="bg-gradient-to-r from-indigo-400 to-sky-300 bg-clip-text text-transparent">in English</span>
            </h1>
            <p className="mt-3 text-sm text-slate-400">Natural language → SQL → live results, powered by dataset cache and Groq.</p>
          </div>
          <span className="hidden rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300 md:inline">SQLite · Dataset Cache · Groq</span>
        </header>

        <form onSubmit={(e) => run(e, true)} className="glass rounded-2xl p-6 md:p-8">
          <label className="block text-sm font-medium text-slate-300">Your question</label>
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. Show names of students older than 20"
            className="mt-2 w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-base text-white outline-none placeholder:text-slate-500 focus:border-indigo-400"
            required
          />
          <div className="mt-3 flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => (
              <button type="button" key={ex} onClick={() => setQuestion(ex)}
                className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300 hover:border-indigo-400/60 hover:text-white">
                {ex}
              </button>
            ))}
          </div>

          <label className="mt-6 block text-sm font-medium text-slate-300">Database schema</label>
          <textarea
            value={schema}
            onChange={(e) => setSchema(e.target.value)}
            rows={5}
            className="mt-2 w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 font-mono text-xs leading-relaxed text-sky-200 outline-none focus:border-indigo-400"
          />

          <div className="mt-6 flex flex-wrap gap-3">
            <button type="submit" disabled={loading} className="glow-btn rounded-xl px-6 py-3 text-sm font-semibold text-white">
              {loading ? "Working…" : "Generate & Run"}
            </button>
            <button type="button" disabled={loading} onClick={(e) => run(e as unknown as React.FormEvent, false)}
              className="rounded-xl border border-white/10 bg-white/5 px-6 py-3 text-sm font-medium text-slate-200 hover:bg-white/10">
              Generate SQL only
            </button>
          </div>
        </form>

        {error && <div className="mt-6 rounded-xl border border-rose-500/30 bg-rose-500/10 px-5 py-3 text-sm text-rose-200">{error}</div>}

        {sql && (
          <section className="glass mt-6 rounded-2xl p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-widest text-indigo-300">Generated SQL</h2>
              {source && <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-sky-300">{source}</span>}
            </div>
            <pre className="mt-3 overflow-x-auto rounded-xl bg-black/40 p-4 font-mono text-sm text-emerald-300">{sql}</pre>
          </section>
        )}

        {result && (
          <section className="glass mt-6 rounded-2xl p-6">
            <h2 className="text-xs font-semibold uppercase tracking-widest text-indigo-300">Results · {result.rows.length} rows</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    {result.columns.map((c) => <th key={c} className="px-4 py-2 font-medium">{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row, i) => (
                    <tr key={i} className="border-b border-white/5 hover:bg-white/5">
                      {row.map((cell, j) => <td key={j} className="px-4 py-2 text-slate-200">{cell ?? "NULL"}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
