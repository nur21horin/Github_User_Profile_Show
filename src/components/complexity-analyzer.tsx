"use client";

import type { GitHubRepo } from "@/lib/types/github";
import { useState } from "react";

type ComplexityReport = {
  repository: string;
  defaultBranch: string;
  sourceFileCount: number;
  analyzedFileCount: number;
  nonBlankSourceLines: number;
  fileTypeDistribution: { type: string; count: number }[];
  largeFiles: { path: string; bytes: number; lines: number; branches: number }[];
  basicIndicators: { filesAtLeast300Lines: number; largestFileLines: number; averageNonBlankLinesPerAnalyzedFile: number; branchLikeTokens: number };
  coverageComplete: boolean;
  notes: string[];
  disclaimer: string;
};

function number(value: number) { return new Intl.NumberFormat().format(value); }

export function ComplexityAnalyzer({ username, repositories }: { username: string; repositories: GitHubRepo[] }) {
  const [repository, setRepository] = useState(repositories[0]?.name ?? "");
  const [report, setReport] = useState<ComplexityReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function analyze() {
    if (!repository) return;
    setLoading(true); setError(null);
    try {
      const response = await fetch(`/api/github/${encodeURIComponent(username)}/complexity`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ repository }) });
      const body = await response.json() as ComplexityReport & { error?: string };
      if (!response.ok) throw new Error(body.error || "Static analysis failed.");
      setReport(body);
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : "Static analysis failed."); }
    finally { setLoading(false); }
  }

  const maxTypeCount = Math.max(1, ...(report?.fileTypeDistribution.map((item) => item.count) ?? []));
  return (
    <section aria-labelledby="complexity-analyzer-title" className="rounded-2xl border border-orange-200/80 bg-white/90 p-5 shadow-sm dark:border-orange-400/15 dark:bg-[#1E293B]/85">
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-orange-700 dark:text-orange-300">Static analysis</p>
      <h2 id="complexity-analyzer-title" className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">Codebase complexity analyzer</h2>
      <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Inspect source file counts, nonblank lines, file types, large files, and basic branch-like token counts in a public repository.</p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <label className="flex-1 text-xs font-medium text-slate-600 dark:text-slate-300">Public repository<select value={repository} onChange={(event) => { setRepository(event.target.value); setReport(null); }} disabled={!repositories.length} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:ring-2 focus:ring-orange-500/30 disabled:opacity-50 dark:border-white/10 dark:bg-[#0F172A] dark:text-slate-100">{repositories.map((repo) => <option key={repo.id} value={repo.name}>{repo.name}</option>)}</select></label>
        <button type="button" onClick={() => void analyze()} disabled={loading || !repositories.length} className="self-end rounded-lg bg-orange-700 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-600 disabled:opacity-60 dark:bg-orange-400 dark:text-orange-950">{loading ? "Analyzing files…" : report ? "Analyze again" : "Analyze codebase"}</button>
      </div>
      {!repositories.length && <p className="mt-3 text-xs text-slate-500">No public owned repositories are available to analyze.</p>}
      {error && <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-400/20 dark:bg-rose-950/30 dark:text-rose-200">{error}</p>}
      {report && !loading && <div className="mt-4 border-t border-slate-200 pt-4 dark:border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{report.repository}</h3><span className={`rounded-full px-2 py-1 text-[10px] font-medium ${report.coverageComplete ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200" : "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-100"}`}>{report.coverageComplete ? "Full bounded scan" : "Partial scan"}</span></div>
        <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{[["Source files", number(report.sourceFileCount)], ["Files analyzed", number(report.analyzedFileCount)], ["Nonblank lines", number(report.nonBlankSourceLines)], ["Files ≥300 lines", number(report.basicIndicators.filesAtLeast300Lines)]].map(([label, value]) => <div key={label} className="rounded-lg border border-slate-200 p-2.5 dark:border-white/10"><dt className="text-[10px] text-slate-500 dark:text-slate-400">{label}</dt><dd className="mt-1 text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">{value}</dd></div>)}</dl>
        <div className="mt-4 grid gap-4 md:grid-cols-2"><section><h4 className="text-xs font-semibold text-slate-700 dark:text-slate-200">File-type distribution</h4><div className="mt-2 space-y-2">{report.fileTypeDistribution.slice(0, 8).map((item) => <div key={item.type}><div className="mb-0.5 flex justify-between text-[10px] text-slate-500 dark:text-slate-400"><span>{item.type}</span><span>{item.count}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700"><div className="h-full rounded-full bg-orange-500" style={{ width: `${item.count / maxTypeCount * 100}%` }} /></div></div>)}</div></section><section><h4 className="text-xs font-semibold text-slate-700 dark:text-slate-200">Basic indicators</h4><dl className="mt-2 space-y-2 text-[11px] text-slate-600 dark:text-slate-300"><div className="flex justify-between"><dt>Largest file</dt><dd>{number(report.basicIndicators.largestFileLines)} nonblank lines</dd></div><div className="flex justify-between"><dt>Average file size</dt><dd>{number(report.basicIndicators.averageNonBlankLinesPerAnalyzedFile)} lines</dd></div><div className="flex justify-between"><dt>Branch-like tokens*</dt><dd>{number(report.basicIndicators.branchLikeTokens)}</dd></div></dl></section></div>
        {report.largeFiles.length > 0 && <section className="mt-4"><h4 className="text-xs font-semibold text-slate-700 dark:text-slate-200">Large source files</h4><ul className="mt-2 space-y-1">{report.largeFiles.map((file) => <li key={file.path} className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-2 text-[10px] dark:bg-white/5"><code className="break-all text-slate-700 dark:text-slate-200">{file.path}</code><span className="text-slate-500 dark:text-slate-400">{number(file.lines)} lines · {Math.round(file.bytes / 1024)} KB</span></li>)}</ul></section>}
        {report.notes.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-4 text-[10px] text-amber-800 dark:text-amber-200">{report.notes.map((note) => <li key={note}>{note}</li>)}</ul>}
        <p className="mt-4 rounded-lg border border-orange-200 bg-orange-50 p-3 text-[10px] leading-relaxed text-orange-950 dark:border-orange-400/15 dark:bg-orange-950/20 dark:text-orange-100">{report.disclaimer} *Branch-like token counts are approximate language-agnostic heuristics, not cyclomatic complexity.</p>
      </div>}
    </section>
  );
}
