"use client";

import type { GitHubProfilePayload } from "@/lib/types/github";
import { DEFAULT_GITHUB_USERNAME } from "@/lib/constants";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CompareUsers } from "@/components/compare-users";
import { GitHubProfilePanel } from "@/components/github-profile-panel";
import { LanguageIntelligence } from "@/components/language-intelligence";
import { GitHubProfileSkeleton } from "@/components/github-skeleton";
import { RateLimitBanner } from "@/components/rate-limit-banner";
import { DeveloperIntelligence } from "@/components/developer-intelligence";
import { CareerReadinessAnalyzer } from "@/components/career-readiness-analyzer";
import { ComplexityAnalyzer } from "@/components/complexity-analyzer";
import { ProfileCardGenerator } from "@/components/profile-card-generator";
import { getWrappedCache } from "@/lib/wrapped-cache";
import { primeWrappedDashboardProfile } from "@/lib/github-wrapped";

const STORAGE_KEY = "gh-usersearch-saved-v1";

type SavedEntry = { login: string; avatar_url: string };

function readSaved(): SavedEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSaved(entries: SavedEntry[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
}

export function GitHubExplorer() {
  const [query, setQuery] = useState(DEFAULT_GITHUB_USERNAME);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<GitHubProfilePayload | null>(null);
  const [rateLimit, setRateLimit] = useState<
    GitHubProfilePayload["rateLimit"] | null
  >(null);
  const [saved, setSaved] = useState<SavedEntry[]>([]);

  useEffect(() => {
    const t = window.setTimeout(() => setSaved(readSaved()), 0);
    return () => window.clearTimeout(t);
  }, []);

  const savedSet = useMemo(
    () => new Set(saved.map((s) => s.login.toLowerCase())),
    [saved],
  );

  const load = useCallback(async (username: string) => {
    const u = username.trim();
    if (!u) {
      setError("Enter a GitHub username");
      return;
    }
    setLoading(true);
    setError(null);
    setData(null);
    setRateLimit(null);
    try {
      const res = await fetch(`/api/github/${encodeURIComponent(u)}`);
      const json = (await res.json()) as {
        error?: string;
        rateLimit?: GitHubProfilePayload["rateLimit"];
      } & Partial<GitHubProfilePayload>;
      if (!res.ok) {
        setError(json.error || "Request failed");
        if (json.rateLimit) setRateLimit(json.rateLimit);
        return;
      }
      const payload = json as GitHubProfilePayload;
      await primeWrappedDashboardProfile(getWrappedCache(), payload.user, payload.allRepos);
      setData(payload);
      setRateLimit(payload.rateLimit);
    } catch {
      setError("Network error — try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load(DEFAULT_GITHUB_USERNAME);
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  function toggleSave() {
    if (!data?.user) return;
    const login = data.user.login;
    const exists = savedSet.has(login.toLowerCase());
    let next: SavedEntry[];
    if (exists) {
      next = saved.filter((s) => s.login.toLowerCase() !== login.toLowerCase());
    } else {
      next = [
        { login: data.user.login, avatar_url: data.user.avatar_url },
        ...saved.filter((s) => s.login.toLowerCase() !== login.toLowerCase()),
      ].slice(0, 12);
    }
    setSaved(next);
    writeSaved(next);
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-zinc-200/80 bg-white/90 p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950/70">
        <h2 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          GitHub profile
        </h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Search any public GitHub user. Data comes from the GitHub REST API.
        </p>
        <form
          className="mt-4 flex flex-col gap-3 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            void load(query);
          }}
        >
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="GitHub username"
            autoComplete="off"
            spellCheck={false}
            className="w-full flex-1 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm text-zinc-900 outline-none ring-sky-500/30 placeholder:text-zinc-400 focus:ring-2 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <button
            type="submit"
            disabled={loading}
            className="rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-sky-500 dark:hover:bg-sky-400"
          >
            {loading ? "Searching…" : "Search"}
          </button>
        </form>

        {saved.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-500">
              Saved
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {saved.map((s) => (
                <button
                  key={s.login}
                  type="button"
                  onClick={() => {
                    setQuery(s.login);
                    void load(s.login);
                  }}
                  className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-zinc-50 py-1 pl-1 pr-3 text-xs font-medium text-zinc-800 transition hover:border-sky-300 hover:bg-white dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-sky-500/40 dark:hover:bg-zinc-800"
                >
                  <span className="relative h-7 w-7 overflow-hidden rounded-full">
                    <Image
                      src={s.avatar_url}
                      alt=""
                      fill
                      className="object-cover"
                      sizes="28px"
                      aria-hidden
                    />
                  </span>
                  {s.login}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {rateLimit && <RateLimitBanner {...rateLimit} />}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      )}

      {loading && <GitHubProfileSkeleton />}
      {!loading && data?.user && (
        <>
          <GitHubProfilePanel
            key={data.user.id}
            data={data}
            onSave={toggleSave}
            saved={savedSet.has(data.user.login.toLowerCase())}
          />
          <ProfileCardGenerator user={data.user} repositories={data.allRepos} />
          <LanguageIntelligence username={data.user.login} />
          <DeveloperIntelligence username={data.user.login} />
          <CareerReadinessAnalyzer username={data.user.login} />
          <ComplexityAnalyzer username={data.user.login} repositories={data.allRepos} />
        </>
      )}

      <CompareUsers />
    </div>
  );
}
