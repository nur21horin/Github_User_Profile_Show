"use client";

import ReactMarkdown from "react-markdown";
import { useState } from "react";

type IntelligenceResult = {
  summary: string;
  generatedAt: string;
  evidenceScope: {
    repositoriesReturned: number;
    languageAnalysisAvailable: boolean;
    activityAnalysisAvailable: boolean;
  };
};

export function DeveloperIntelligence({ username }: { username: string }) {
  const [result, setResult] = useState<IntelligenceResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generate() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/github/${encodeURIComponent(username)}/intelligence`, { method: "POST" });
      const body = await response.json() as IntelligenceResult & { error?: string };
      if (!response.ok) throw new Error(body.error || "Unable to generate developer intelligence.");
      setResult(body);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to generate developer intelligence.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-labelledby="developer-intelligence-title" className="rounded-2xl border border-violet-200/80 bg-white/90 p-5 shadow-sm dark:border-violet-400/15 dark:bg-[#1E293B]/85">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-violet-700 dark:text-violet-300">Groq powered · evidence based</p>
          <h2 id="developer-intelligence-title" className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">AI developer intelligence</h2>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">Summarizes public repositories, measured language share, and public commit history. It flags gaps and keeps observations tied to the available evidence.</p>
        </div>
        <button type="button" onClick={() => void generate()} disabled={loading} className="shrink-0 rounded-lg bg-violet-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-violet-600 disabled:cursor-wait disabled:opacity-60 dark:bg-violet-400 dark:text-violet-950 dark:hover:bg-violet-300">{loading ? "Analyzing…" : result ? "Refresh analysis" : "Generate profile summary"}</button>
      </div>

      {loading && <div role="status" className="mt-4 animate-pulse space-y-2"><div className="h-3 w-11/12 rounded bg-slate-200 dark:bg-white/10" /><div className="h-3 w-4/5 rounded bg-slate-200 dark:bg-white/10" /><div className="h-3 w-2/3 rounded bg-slate-200 dark:bg-white/10" /><span className="sr-only">Generating an evidence based profile analysis.</span></div>}
      {error && <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-400/20 dark:bg-rose-950/30 dark:text-rose-200">{error}</div>}
      {!loading && !result && !error && <p className="mt-4 rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">Generate an analysis for @{username} using the latest available public GitHub data.</p>}
      {result && !loading && <div className="mt-4 border-t border-slate-200 pt-4 dark:border-white/10">
        <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-slate-500 dark:text-slate-400"><span>{result.evidenceScope.repositoriesReturned} repositories returned</span><span>Languages {result.evidenceScope.languageAnalysisAvailable ? "included" : "unavailable"}</span><span>Activity {result.evidenceScope.activityAnalysisAvailable ? "included" : "unavailable"}</span><span>Generated {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(result.generatedAt))}</span></div>
        <div className="prose prose-sm max-w-none prose-headings:mb-2 prose-headings:mt-4 prose-headings:text-slate-900 prose-p:my-2 prose-li:my-1 prose-strong:text-slate-800 dark:prose-invert dark:prose-headings:text-slate-100 dark:prose-strong:text-slate-100">
          <ReactMarkdown>{result.summary}</ReactMarkdown>
        </div>
      </div>}
    </section>
  );
}
