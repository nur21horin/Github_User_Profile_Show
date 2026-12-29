"use client";

import type { GitHubProfilePayload } from "@/lib/types/github";
import Link from "next/link";
import { useMemo, useState } from "react";

type Entry = { profile: GitHubProfilePayload | null; issue?: string };
type Metric = "followers" | "repositories" | "loadedStars";

async function fetchProfile(username: string): Promise<GitHubProfilePayload> {
  const response = await fetch(`/api/github/${encodeURIComponent(username)}`);
  const body = await response.json() as GitHubProfilePayload & { error?: string };
  if (!response.ok) throw new Error(body.error || `Could not load @${username}`);
  return body;
}

export function DeveloperLeaderboard() {
  const [usernames, setUsernames] = useState("nur21horin, torvalds");
  const [metric, setMetric] = useState<Metric>("followers");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const selected = [...new Set(usernames.split(/[\s,]+/).map((name) => name.trim()).filter(Boolean))].slice(0, 8);
    if (selected.length < 2) { setError("Enter at least two usernames, separated by commas."); return; }
    setLoading(true); setError(null);
    const results = await Promise.all(selected.map(async (username): Promise<Entry> => {
      try { return { profile: await fetchProfile(username) }; }
      catch (requestError) { return { profile: null, issue: requestError instanceof Error ? requestError.message : "Profile unavailable." }; }
    }));
    setEntries(results); setLoading(false);
  }

  const ranked = useMemo(() => entries.filter((entry): entry is Entry & { profile: GitHubProfilePayload } => entry.profile !== null).sort((left, right) => {
    const value = (entry: Entry & { profile: GitHubProfilePayload }) => metric === "followers" ? entry.profile.user.followers : metric === "repositories" ? entry.profile.user.public_repos : entry.profile.allRepos.reduce((sum, repo) => sum + repo.stargazers_count, 0);
    return value(right) - value(left) || left.profile.user.login.localeCompare(right.profile.user.login);
  }), [entries, metric]);
  const valueFor = (profile: GitHubProfilePayload) => metric === "followers" ? profile.user.followers : metric === "repositories" ? profile.user.public_repos : profile.allRepos.reduce((sum, repo) => sum + repo.stargazers_count, 0);
  const maxValue = Math.max(1, ...ranked.map((entry) => valueFor(entry.profile)));
  const metricLabel = metric === "followers" ? "Public followers" : metric === "repositories" ? "Public repositories" : "Stars across loaded repositories";

  return (
    <section aria-labelledby="developer-leaderboard-title" className="rounded-2xl border border-amber-200/80 bg-white/90 p-5 shadow-sm dark:border-amber-400/15 dark:bg-[#1E293B]/85">
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-700 dark:text-amber-300">Manual cohort · transparent metrics</p>
      <h3 id="developer-leaderboard-title" className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">Developer leaderboard</h3>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Choose a group of public GitHub developers and rank them by a visible metric. This is not a measure of developer quality.</p>
      <label className="mt-4 block text-xs font-medium text-slate-600 dark:text-slate-300">Usernames, separated by commas<input value={usernames} onChange={(event) => setUsernames(event.target.value)} placeholder="octocat, torvalds, username" className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:ring-2 focus:ring-amber-500/30 dark:border-white/10 dark:bg-[#0F172A] dark:text-slate-100" /></label>
      <div className="mt-2 flex flex-wrap items-center gap-2"><label className="text-xs text-slate-500 dark:text-slate-400">Rank by<select value={metric} onChange={(event) => setMetric(event.target.value as Metric)} className="ml-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 dark:border-white/10 dark:bg-[#0F172A] dark:text-slate-100"><option value="followers">Followers</option><option value="repositories">Public repositories</option><option value="loadedStars">Stars across loaded repositories</option></select></label><button type="button" onClick={() => void load()} disabled={loading} className="ml-auto rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-60 dark:bg-amber-400 dark:text-amber-950">{loading ? "Loading profiles…" : "Build leaderboard"}</button></div>
      <p className="mt-2 text-[10px] text-slate-500 dark:text-slate-400">Up to 8 users. Star totals use repositories returned by this dashboard and may be capped for very large accounts.</p>
      {error && <p role="alert" className="mt-3 text-xs text-rose-700 dark:text-rose-300">{error}</p>}
      {entries.length > 0 && <div className="mt-4 border-t border-slate-200 pt-3 dark:border-white/10"><p className="mb-3 text-xs font-semibold text-slate-700 dark:text-slate-200">Ranking by {metricLabel}</p>{ranked.map((entry, index) => { const value = valueFor(entry.profile); return <div key={entry.profile.user.id} className="mb-3 last:mb-0"><div className="flex items-center gap-2 text-xs"><span className="w-5 font-semibold tabular-nums text-slate-400">{index + 1}.</span><Link href={`/user/${encodeURIComponent(entry.profile.user.login)}`} className="font-semibold text-slate-800 hover:text-[#167f70] hover:underline dark:text-slate-100">@{entry.profile.user.login}</Link><span className="ml-auto font-semibold tabular-nums text-slate-700 dark:text-slate-200">{value.toLocaleString()}</span></div><div className="ml-7 mt-1 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10"><div className="h-full rounded-full bg-amber-500" style={{ width: `${value / maxValue * 100}%` }} /></div></div>; })}{entries.filter((entry) => entry.issue).map((entry, index) => <p key={`${entry.issue}-${index}`} className="mt-2 text-[10px] text-amber-800 dark:text-amber-200">{entry.issue}</p>)}</div>}
    </section>
  );
}
