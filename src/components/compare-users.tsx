"use client";

import type { GitHubProfilePayload } from "@/lib/types/github";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";

async function loadProfile(username: string) {
  const res = await fetch(`/api/github/${encodeURIComponent(username)}`);
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(j.error || res.statusText);
  }
  return (await res.json()) as GitHubProfilePayload;
}

export function CompareUsers() {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [left, setLeft] = useState<GitHubProfilePayload | null>(null);
  const [right, setRight] = useState<GitHubProfilePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runCompare() {
    setError(null);
    setLoading(true);
    setLeft(null);
    setRight(null);
    try {
      const [pa, pb] = await Promise.all([loadProfile(a), loadProfile(b)]);
      setLeft(pa);
      setRight(pb);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Compare failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl border border-zinc-200/80 bg-white/90 p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950/70">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Compare users</h3>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-500">Load two GitHub profiles side by side.</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
          User A
          <input
            value={a}
            onChange={(e) => setA(e.target.value)}
            placeholder="nur21horin"
            className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 outline-none ring-sky-500/30 focus:ring-2 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </label>
        <label className="flex-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
          User B
          <input
            value={b}
            onChange={(e) => setB(e.target.value)}
            placeholder="torvalds"
            className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 outline-none ring-sky-500/30 focus:ring-2 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </label>
        <button
          type="button"
          onClick={runCompare}
          disabled={loading || !a.trim() || !b.trim()}
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
        >
          {loading ? "Loading…" : "Compare"}
        </button>
      </div>
      {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}

      {left && right && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {[left, right].map((side, idx) => (
            <div
              key={side.user.id}
              className="rounded-xl border border-zinc-200/80 bg-zinc-50/80 p-4 dark:border-zinc-800 dark:bg-zinc-900/40"
            >
              <div className="flex items-center gap-3">
                <div className="relative h-12 w-12 overflow-hidden rounded-full border border-zinc-200 dark:border-zinc-700">
                  <Image src={side.user.avatar_url} alt={side.user.login} fill className="object-cover" sizes="48px" />
                </div>
                <div className="min-w-0">
                  <p className="truncate font-medium text-zinc-900 dark:text-zinc-100">{side.user.name || side.user.login}</p>
                  <Link href={side.user.html_url} target="_blank" className="text-xs text-sky-600 hover:underline dark:text-sky-400">
                    @{side.user.login}
                  </Link>
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                <div>
                  <dt>Followers</dt>
                  <dd className="font-semibold text-zinc-900 dark:text-zinc-100">{side.user.followers}</dd>
                </div>
                <div>
                  <dt>Following</dt>
                  <dd className="font-semibold text-zinc-900 dark:text-zinc-100">{side.user.following}</dd>
                </div>
                <div>
                  <dt>Public repos</dt>
                  <dd className="font-semibold text-zinc-900 dark:text-zinc-100">{side.user.public_repos}</dd>
                </div>
                <div>
                  <dt>Top repo ★</dt>
                  <dd className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                    {side.repos[0] ? `${side.repos[0].name} (${side.repos[0].stargazers_count})` : "—"}
                  </dd>
                </div>
              </dl>
              {idx === 0 && (
                <p className="mt-2 text-[10px] uppercase tracking-wider text-zinc-400">User A</p>
              )}
              {idx === 1 && (
                <p className="mt-2 text-[10px] uppercase tracking-wider text-zinc-400">User B</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
