"use client";

import type { GitHubRepo, GitHubUser } from "@/lib/types/github";
import { toPng } from "html-to-image";
import Image from "next/image";
import { useMemo, useRef, useState } from "react";

type Language = { name: string; percentage: number };

export function ProfileCardGenerator({ user, repositories, languages = [] }: { user: GitHubUser; repositories: GitHubRepo[]; languages?: Language[] }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const displayLanguages = useMemo(() => {
    if (languages.length) return languages.slice(0, 4);
    const counts = new Map<string, number>();
    for (const repo of repositories) if (repo.language) counts.set(repo.language, (counts.get(repo.language) ?? 0) + 1);
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0) || 1;
    return [...counts.entries()].map(([name, count]) => ({ name, percentage: count / total * 100 })).sort((a, b) => b.percentage - a.percentage).slice(0, 4);
  }, [languages, repositories]);

  async function downloadCard() {
    if (!cardRef.current) return;
    setDownloading(true); setError(null);
    try {
      const image = await toPng(cardRef.current, { pixelRatio: 2, cacheBust: true });
      const link = document.createElement("a");
      link.download = `${user.login}-developer-card.png`;
      link.href = image;
      link.click();
    } catch { setError("Could not export the card. Try again after the profile image has loaded."); }
    finally { setDownloading(false); }
  }

  const highlights = repositories.slice(0, 2);
  return (
    <section aria-labelledby="profile-card-title" className="rounded-2xl border border-indigo-200/80 bg-white/90 p-5 shadow-sm dark:border-indigo-400/15 dark:bg-[#1E293B]/85">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-indigo-700 dark:text-indigo-300">Shareable asset</p><h2 id="profile-card-title" className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">Developer profile card</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">A PNG card with public stats, languages, and repository highlights.</p></div><button type="button" onClick={() => void downloadCard()} disabled={downloading} className="rounded-lg bg-indigo-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-600 disabled:opacity-60 dark:bg-indigo-400 dark:text-indigo-950">{downloading ? "Preparing…" : "Download PNG"}</button></div>
      <div className="mt-4 overflow-x-auto pb-1"><div ref={cardRef} className="relative flex aspect-[5/3] min-w-[340px] max-w-[600px] flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br from-[#0f172a] via-[#183b4b] to-[#167f70] p-5 text-white shadow-lg sm:p-7">
        <div className="absolute -right-12 -top-20 h-64 w-64 rounded-full border border-white/10" /><div className="absolute -right-2 -top-10 h-44 w-44 rounded-full border border-white/10" />
        <div className="relative flex items-center gap-3"><Image src={user.avatar_url} alt="" width={56} height={56} crossOrigin="anonymous" className="rounded-2xl border border-white/30" /><div className="min-w-0"><p className="truncate text-lg font-bold sm:text-xl">{user.name || user.login}</p><p className="text-xs text-emerald-100/80">@{user.login}</p></div><span className="ml-auto text-[9px] font-semibold uppercase tracking-[0.18em] text-emerald-100/70">Developer profile</span></div>
        <div className="relative grid grid-cols-3 gap-2 border-y border-white/15 py-3 text-center"><div><p className="text-lg font-bold tabular-nums sm:text-2xl">{user.followers.toLocaleString()}</p><p className="text-[9px] text-white/65 sm:text-[10px]">followers</p></div><div><p className="text-lg font-bold tabular-nums sm:text-2xl">{user.public_repos.toLocaleString()}</p><p className="text-[9px] text-white/65 sm:text-[10px]">public repos</p></div><div><p className="text-lg font-bold tabular-nums sm:text-2xl">{repositories.reduce((sum, repo) => sum + repo.stargazers_count, 0).toLocaleString()}</p><p className="text-[9px] text-white/65 sm:text-[10px]">stars in loaded repos</p></div></div>
        <div className="relative grid grid-cols-2 gap-4"><div><p className="mb-1.5 text-[9px] font-semibold uppercase tracking-[0.15em] text-emerald-100/65">Top languages</p><div className="flex flex-wrap gap-1">{displayLanguages.length ? displayLanguages.map((language) => <span key={language.name} className="rounded-full border border-white/15 bg-white/10 px-2 py-1 text-[9px]">{language.name} · {language.percentage.toFixed(0)}%</span>) : <span className="text-[10px] text-white/60">No language data</span>}</div></div><div><p className="mb-1.5 text-[9px] font-semibold uppercase tracking-[0.15em] text-emerald-100/65">Repository highlights</p><div className="space-y-1">{highlights.length ? highlights.map((repo) => <p key={repo.id} className="truncate text-[10px] font-medium">{repo.name}<span className="ml-1 text-amber-200">★ {repo.stargazers_count}</span></p>) : <p className="text-[10px] text-white/60">No public repositories</p>}</div></div></div>
        <p className="relative text-right text-[9px] text-white/55">github.com/{user.login}</p>
      </div></div>
      {error && <p role="alert" className="mt-2 text-xs text-rose-700 dark:text-rose-300">{error}</p>}
    </section>
  );
}
