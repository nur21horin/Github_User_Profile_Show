"use client";

import type { GitHubProfilePayload } from "@/lib/types/github";
import type { LanguageIntelligenceData } from "@/lib/types/language-intelligence";
import type { MonthlyCommitAnalyticsData } from "@/lib/types/analytics";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";

type ComparisonSide = { profile: GitHubProfilePayload; languages: LanguageIntelligenceData | null; activity: MonthlyCommitAnalyticsData | null };

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  const result = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
  return result;
}

function number(value: number) { return new Intl.NumberFormat().format(value); }

export function CompareUsers() {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [left, setLeft] = useState<ComparisonSide | null>(null);
  const [right, setRight] = useState<ComparisonSide | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSummary, setAiSummary] = useState("");
  const [aiError, setAiError] = useState<string | null>(null);

  async function runCompare() {
    if (a.trim().toLowerCase() === b.trim().toLowerCase()) { setError("Enter two different GitHub usernames."); return; }
    setError(null); setAiSummary(""); setAiError(null); setLoading(true); setLeft(null); setRight(null);
    try {
      const profiles = await Promise.all([getJson<GitHubProfilePayload>(`/api/github/${encodeURIComponent(a.trim())}`), getJson<GitHubProfilePayload>(`/api/github/${encodeURIComponent(b.trim())}`)]);
      const extras = await Promise.all(profiles.map(async (profile) => {
        const [languages, activity] = await Promise.allSettled([
          getJson<LanguageIntelligenceData>(`/api/github/${encodeURIComponent(profile.user.login)}/languages`),
          getJson<MonthlyCommitAnalyticsData>(`/api/github/${encodeURIComponent(profile.user.login)}/analytics`),
        ]);
        return { profile, languages: languages.status === "fulfilled" ? languages.value : null, activity: activity.status === "fulfilled" ? activity.value : null };
      }));
      setLeft(extras[0]); setRight(extras[1]);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Compare failed");
    } finally { setLoading(false); }
  }

  const languageRows = useMemo(() => {
    if (!left?.languages || !right?.languages) return [];
    const all = new Map<string, { left: number; right: number }>();
    for (const entry of left.languages.languages) all.set(entry.name, { left: entry.percentage, right: all.get(entry.name)?.right ?? 0 });
    for (const entry of right.languages.languages) all.set(entry.name, { left: all.get(entry.name)?.left ?? 0, right: entry.percentage });
    return [...all.entries()].map(([name, values]) => ({ name, ...values })).sort((x, y) => Math.max(y.left, y.right) - Math.max(x.left, x.right)).slice(0, 8);
  }, [left, right]);

  async function generateAiComparison() {
    if (!left || !right) return;
    setAiLoading(true); setAiError(null); setAiSummary("");
    const facts = [left, right].map(({ profile, languages, activity }) => ({
      username: profile.user.login,
      followers: profile.user.followers,
      publicRepositoryCountFromProfile: profile.user.public_repos,
      repositoriesLoaded: profile.allRepos.length,
      starsAcrossLoadedRepositories: profile.allRepos.reduce((sum, repository) => sum + repository.stargazers_count, 0),
      topRepositories: profile.allRepos.slice(0, 5).map((repository) => ({ name: repository.name, stars: repository.stargazers_count, language: repository.language })),
      languagePercentages: languages?.languages.slice(0, 8).map((language) => ({ name: language.name, percentage: Number(language.percentage.toFixed(1)) })) ?? "unavailable",
      publicCommitContributionsLast12Months: activity?.totalCommitContributions ?? "unavailable",
      monthlyCommits: activity?.monthlyStatistics.map((month) => ({ month: month.label, commits: month.commitCount })) ?? "unavailable",
    }));
    const prompt = `Compare these two public developer profiles using only the supplied facts. Explain concrete differences in repositories, language mix, and public commit activity. Cite numbers and usernames in every claim. Call out unavailable or incomplete evidence, and avoid claims about skill, quality, or causation. Keep it concise with 3-5 bullets.\n\nDATA:\n${JSON.stringify(facts, null, 2)}`;
    try {
      const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: prompt }] }) });
      if (!response.ok) { const body = await response.json().catch(() => ({})) as { error?: string }; throw new Error(body.error || `AI comparison failed (${response.status})`); }
      if (!response.body) throw new Error("AI comparison returned no response stream.");
      const reader = response.body.getReader(); const decoder = new TextDecoder();
      while (true) { const { done, value } = await reader.read(); if (done) break; setAiSummary((current) => current + decoder.decode(value, { stream: true })); }
    } catch (requestError) { setAiError(requestError instanceof Error ? requestError.message : "AI comparison failed."); }
    finally { setAiLoading(false); }
  }

  return (
    <section className="rounded-2xl border border-zinc-200/80 bg-white/90 p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950/70">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Advanced developer comparison</h3>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-500">Compare public repositories, language composition, and the last 12 months of contribution activity.</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">Developer A<input value={a} onChange={(event) => setA(event.target.value)} placeholder="nur21horin" className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-sky-500/30 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100" /></label>
        <label className="flex-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">Developer B<input value={b} onChange={(event) => setB(event.target.value)} placeholder="torvalds" className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-sky-500/30 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100" /></label>
        <button type="button" onClick={() => void runCompare()} disabled={loading || !a.trim() || !b.trim()} className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900">{loading ? "Loading…" : "Compare"}</button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}

      {left && right && <div className="mt-6 space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          {[left, right].map((side, index) => <article key={side.profile.user.id} className="rounded-xl border border-zinc-200/80 bg-zinc-50/80 p-4 dark:border-zinc-800 dark:bg-zinc-900/40">
            <div className="flex items-center gap-3"><Image src={side.profile.user.avatar_url} alt="" width={48} height={48} className="rounded-full border border-zinc-200 dark:border-zinc-700" /><div className="min-w-0"><p className="truncate font-medium text-zinc-900 dark:text-zinc-100">{side.profile.user.name || side.profile.user.login}</p><Link href={`/user/${encodeURIComponent(side.profile.user.login)}`} className="text-xs text-sky-600 hover:underline dark:text-sky-400">@{side.profile.user.login} · share profile</Link></div><span className="ml-auto text-[10px] uppercase tracking-wider text-zinc-400">Developer {index ? "B" : "A"}</span></div>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-xs"><Metric label="Followers" value={number(side.profile.user.followers)} /><Metric label="Public repos" value={number(side.profile.user.public_repos)} /><Metric label="Loaded repo stars" value={number(side.profile.allRepos.reduce((sum, repository) => sum + repository.stargazers_count, 0))} /><Metric label="12 month commits" value={side.activity ? number(side.activity.totalCommitContributions) : "Unavailable"} /></dl>
            {!side.activity && <p className="mt-2 text-[10px] text-amber-700 dark:text-amber-300">Activity data unavailable. GraphQL token access may be missing.</p>}
            {!side.languages && <p className="mt-1 text-[10px] text-amber-700 dark:text-amber-300">Language breakdown unavailable.</p>}
          </article>)}
        </div>

        <section className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
          <h4 className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">Repository comparison</h4>
          <p className="mt-1 text-[10px] text-zinc-500">GitHub profile repository totals and stars summed from repositories loaded by this dashboard.</p>
          <div className="mt-3 space-y-3">{[
            { label: "Public repositories", aValue: left.profile.user.public_repos, bValue: right.profile.user.public_repos },
            { label: "Stars on loaded repositories", aValue: left.profile.allRepos.reduce((sum, repo) => sum + repo.stargazers_count, 0), bValue: right.profile.allRepos.reduce((sum, repo) => sum + repo.stargazers_count, 0) },
          ].map((row) => { const max = Math.max(row.aValue, row.bValue, 1); return <div key={row.label}><div className="mb-1 flex justify-between text-xs text-zinc-600 dark:text-zinc-300"><span>{row.label}</span><span>{number(row.aValue)} vs {number(row.bValue)}</span></div><div className="flex h-2 gap-1"><div className="h-full rounded-full bg-sky-500" style={{ width: `${row.aValue / max * 50}%` }} /><div className="h-full rounded-full bg-fuchsia-500" style={{ width: `${row.bValue / max * 50}%` }} /></div></div>; })}</div>
          <div className="mt-3 flex flex-wrap gap-3 text-[10px] text-zinc-500"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-sky-500" />{left.profile.user.login}</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-fuchsia-500" />{right.profile.user.login}</span></div>
        </section>

        {languageRows.length > 0 ? <section className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800"><h4 className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">Language comparison</h4><p className="mt-1 text-[10px] text-zinc-500">Share of analyzed source code bytes; bars are scaled to the larger percentage for each language.</p><div className="mt-3 space-y-3">{languageRows.map((row) => { const max = Math.max(row.left, row.right, 1); return <div key={row.name}><div className="mb-1 flex justify-between text-xs text-zinc-600 dark:text-zinc-300"><span>{row.name}</span><span>{row.left.toFixed(1)}% · {row.right.toFixed(1)}%</span></div><div className="space-y-1"><div className="h-1.5 rounded-full bg-sky-500" style={{ width: `${row.left / max * 100}%` }} /><div className="h-1.5 rounded-full bg-fuchsia-500" style={{ width: `${row.right / max * 100}%` }} /></div></div>; })}</div></section> : <p className="text-xs text-zinc-500">Language chart needs analysis for both developers.</p>}

        <section className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800"><h4 className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">Public activity comparison</h4><p className="mt-1 text-[10px] text-zinc-500">Monthly commit contributions from owned public repositories, last 12 months.</p>{left.activity && right.activity ? <div className="mt-3 grid grid-cols-2 gap-4">{[left, right].map((side) => { const max = Math.max(...side.activity!.monthlyStatistics.map((month) => month.commitCount), 1); return <div key={side.profile.user.id}><p className="mb-2 text-xs font-medium text-zinc-700 dark:text-zinc-200">{side.profile.user.login}</p><div className="flex h-24 items-end gap-1">{side.activity!.monthlyStatistics.map((month) => <div key={month.month} title={`${month.label}: ${month.commitCount} commits`} className="min-w-0 flex-1 rounded-t bg-sky-500/80 dark:bg-sky-400/80" style={{ height: `${Math.max(3, month.commitCount / max * 100)}%` }} />)}</div><div className="mt-1 flex justify-between text-[9px] text-zinc-400"><span>{side.activity!.monthlyStatistics[0]?.label}</span><span>{side.activity!.monthlyStatistics.at(-1)?.label}</span></div></div>; })}</div> : <p className="mt-3 text-xs text-zinc-500">Commit analytics unavailable for one or both profiles.</p>}</section>

        <section className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-500/20 dark:bg-emerald-950/20"><div className="flex flex-wrap items-center justify-between gap-3"><div><h4 className="text-sm font-semibold text-emerald-950 dark:text-emerald-100">Evidence-based AI comparison</h4><p className="mt-1 text-[10px] text-emerald-900/70 dark:text-emerald-200/70">Uses only the metrics above and names unavailable data.</p></div><button type="button" onClick={() => void generateAiComparison()} disabled={aiLoading} className="rounded-lg bg-emerald-800 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 dark:bg-emerald-500 dark:text-emerald-950">{aiLoading ? "Generating…" : "Generate comparison"}</button></div>{aiError && <p role="alert" className="mt-3 text-xs text-red-700 dark:text-red-300">{aiError}</p>}{aiSummary && <div className="mt-3 whitespace-pre-wrap border-t border-emerald-200 pt-3 text-sm leading-relaxed text-emerald-950 dark:border-emerald-500/20 dark:text-emerald-100">{aiSummary}</div>}</section>
      </div>}
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-zinc-500 dark:text-zinc-400">{label}</dt><dd className="mt-0.5 font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{value}</dd></div>;
}
