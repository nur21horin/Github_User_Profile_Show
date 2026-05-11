"use client";

import type { GitHubProfilePayload } from "@/lib/types/github";
import { motion } from "framer-motion";
import Image from "next/image";
import Link from "next/link";

type Props = {
  data: GitHubProfilePayload;
  onSave: () => void;
  saved: boolean;
};

export function GitHubProfilePanel({ data, onSave, saved }: Props) {
  const { user, repos } = data;
  const displayName = user.name || user.login;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="space-y-6"
    >
      <div className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white/90 shadow-sm backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/70">
        <div className="h-24 bg-gradient-to-r from-sky-500/30 via-indigo-500/25 to-fuchsia-500/20 dark:from-sky-600/20 dark:via-indigo-600/15 dark:to-fuchsia-600/15" />
        <div className="relative -mt-12 flex flex-col gap-6 px-6 pb-6 sm:flex-row sm:items-end">
          <div className="relative h-28 w-28 shrink-0 overflow-hidden rounded-2xl border-4 border-white shadow-md dark:border-zinc-950">
            <Image
              src={user.avatar_url}
              alt={displayName}
              fill
              sizes="112px"
              className="object-cover"
              priority
            />
          </div>
          <div className="min-w-0 flex-1 pt-2 sm:pb-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
                {displayName}
              </h2>
              <Link
                href={user.html_url}
                target="_blank"
                rel="noreferrer"
                className="text-sm font-medium text-sky-600 hover:underline dark:text-sky-400"
              >
                @{user.login}
              </Link>
              <button
                type="button"
                onClick={onSave}
                className={`ml-auto rounded-full border px-3 py-1 text-xs font-medium transition ${
                  saved
                    ? "border-emerald-500/50 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                    : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                }`}
              >
                {saved ? "Saved" : "Save profile"}
              </button>
            </div>
            {user.bio && <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">{user.bio}</p>}
            <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-zinc-600 dark:text-zinc-400">
              <div>
                <dt className="sr-only">Followers</dt>
                <dd>
                  <strong className="text-zinc-900 dark:text-zinc-100">{user.followers.toLocaleString()}</strong> followers
                </dd>
              </div>
              <div>
                <dt className="sr-only">Following</dt>
                <dd>
                  <strong className="text-zinc-900 dark:text-zinc-100">{user.following.toLocaleString()}</strong> following
                </dd>
              </div>
              <div>
                <dt className="sr-only">Repositories</dt>
                <dd>
                  <strong className="text-zinc-900 dark:text-zinc-100">{user.public_repos.toLocaleString()}</strong> public repos
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-zinc-200/80 bg-white/90 p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950/70">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Activity chart</h3>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-500">
          Unofficial contribution heatmap (external).{" "}
          <Link href={`https://github.com/${user.login}`} className="text-sky-600 hover:underline dark:text-sky-400" target="_blank">
            Open full profile on GitHub
          </Link>
        </p>
        <div className="mt-3 overflow-hidden rounded-xl border border-zinc-100 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/50">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`https://ghchart.rshah.org/${encodeURIComponent(user.login)}`}
            alt={`Contribution chart for ${user.login}`}
            className="h-auto w-full max-h-32 object-cover object-top sm:max-h-40"
            loading="lazy"
          />
        </div>
      </div>

      <div>
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Top repositories</h3>
        <ul className="grid gap-3 sm:grid-cols-2">
          {repos.map((repo, i) => (
            <motion.li
              key={repo.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04 }}
            >
              <Link
                href={repo.html_url}
                target="_blank"
                rel="noreferrer"
                className="block rounded-xl border border-zinc-200/80 bg-white/90 p-4 shadow-sm transition hover:border-sky-300/60 hover:shadow-md dark:border-zinc-800 dark:bg-zinc-950/70 dark:hover:border-sky-500/30"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-zinc-900 dark:text-zinc-100">{repo.name}</span>
                  <span className="shrink-0 text-xs text-amber-600 dark:text-amber-400">★ {repo.stargazers_count}</span>
                </div>
                {repo.description && (
                  <p className="mt-1 line-clamp-2 text-xs text-zinc-600 dark:text-zinc-400">{repo.description}</p>
                )}
                <div className="mt-2 flex flex-wrap gap-2 text-xs text-zinc-500">
                  {repo.language && (
                    <span className="rounded-full bg-zinc-100 px-2 py-0.5 dark:bg-zinc-800">{repo.language}</span>
                  )}
                  <span className="text-zinc-400">{repo.full_name}</span>
                </div>
              </Link>
            </motion.li>
          ))}
        </ul>
        {repos.length === 0 && (
          <p className="rounded-xl border border-dashed border-zinc-200 p-6 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
            No public repositories matched the filters.
          </p>
        )}
      </div>
    </motion.div>
  );
}
