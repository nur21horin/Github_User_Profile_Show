"use client";

import ReactMarkdown from "react-markdown";
import { useState } from "react";

const CAREER_PATHS = ["Frontend Developer", "Backend Developer", "Full Stack Developer", "AI/ML Engineer", "Data Scientist"] as const;

export function CareerReadinessAnalyzer({ username }: { username: string }) {
  const [careerPath, setCareerPath] = useState<(typeof CAREER_PATHS)[number]>(CAREER_PATHS[0]);
  const [analysis, setAnalysis] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function analyze() {
    setLoading(true); setError(null);
    try {
      const response = await fetch(`/api/github/${encodeURIComponent(username)}/intelligence`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ careerPath }),
      });
      const body = await response.json() as { summary?: string; error?: string };
      if (!response.ok || !body.summary) throw new Error(body.error || "Career analysis could not be generated.");
      setAnalysis(body.summary);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Career analysis could not be generated.");
    } finally { setLoading(false); }
  }

  return (
    <section aria-labelledby="career-readiness-title" className="rounded-2xl border border-sky-200/80 bg-white/90 p-5 shadow-sm dark:border-sky-400/15 dark:bg-[#1E293B]/85">
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-sky-700 dark:text-sky-300">Career planning · evidence based</p>
        <h2 id="career-readiness-title" className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">Career readiness analyzer</h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Compare public project evidence with a selected role. GitHub activity is only a partial view of someone’s skills.</p>
      </div>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <label className="flex-1 text-xs font-medium text-slate-600 dark:text-slate-300">Career path<select value={careerPath} onChange={(event) => { setCareerPath(event.target.value as (typeof CAREER_PATHS)[number]); setAnalysis(null); }} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:ring-2 focus:ring-sky-500/30 dark:border-white/10 dark:bg-[#0F172A] dark:text-slate-100">{CAREER_PATHS.map((path) => <option key={path}>{path}</option>)}</select></label>
        <button type="button" onClick={() => void analyze()} disabled={loading} className="self-end rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-600 disabled:opacity-60 dark:bg-sky-400 dark:text-sky-950">{loading ? "Analyzing…" : analysis ? "Refresh analysis" : "Analyze profile"}</button>
      </div>
      {loading && <div role="status" className="mt-4 animate-pulse space-y-2"><div className="h-3 w-11/12 rounded bg-slate-200 dark:bg-white/10" /><div className="h-3 w-4/5 rounded bg-slate-200 dark:bg-white/10" /><div className="h-3 w-2/3 rounded bg-slate-200 dark:bg-white/10" /><span className="sr-only">Analyzing public GitHub evidence.</span></div>}
      {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-400/20 dark:bg-rose-950/30 dark:text-rose-200">{error}</p>}
      {analysis && !loading && <div className="prose prose-sm mt-4 max-w-none border-t border-slate-200 pt-4 prose-headings:mb-2 prose-headings:mt-4 prose-headings:text-slate-900 prose-p:my-2 prose-li:my-1 dark:prose-invert dark:prose-headings:text-slate-100"><ReactMarkdown>{analysis}</ReactMarkdown></div>}
    </section>
  );
}
