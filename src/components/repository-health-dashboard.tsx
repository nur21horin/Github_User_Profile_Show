"use client";

import { useMemo, useState } from "react";
import type {
  HealthCheckResult,
  RepositoryHealthRecord,
  RepositoryHealthSummary,
} from "@/lib/types/repository-health";

const HEALTH_CHECKS: { key: keyof RepositoryHealthRecord["checks"]; label: string }[] = [
  { key: "readme", label: "README · 40" },
  { key: "description", label: "Description · 20" },
  { key: "license", label: "License · 20" },
  { key: "recentActivity", label: "Activity · 20" },
];

type Filter = "all" | "needs-attention" | "healthy" | "unknown" | "excluded";

function formatCount(value: number | null) {
  return value == null ? "Unknown" : new Intl.NumberFormat().format(value);
}

function scoreLabel(repository: RepositoryHealthRecord) {
  return repository.score == null
    ? repository.eligibleForScore === true
      ? "Not enough data"
      : "Not scored"
    : `${repository.score.toFixed(1)}%`;
}

function CheckStatus({ label, result }: { label: string; result: HealthCheckResult }) {
  const stateClasses = {
    present: "border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200",
    missing: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-400/20 dark:bg-rose-950/30 dark:text-rose-200",
    unknown: "border-amber-400/40 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-100",
  }[result.state];
  const detail = result.state === "unknown"
    ? "Unknown · not counted"
    : result.state === "present"
      ? `Present · +${result.points}`
      : "Missing · +0";

  return (
    <div className={`min-w-0 rounded-lg border px-2.5 py-2 ${stateClasses}`}>
      <p className="truncate text-[10px] font-medium opacity-80">{label}</p>
      <p className="mt-0.5 text-xs font-semibold">{detail}</p>
    </div>
  );
}

function RepositoryHealthRow({ repository }: { repository: RepositoryHealthRecord }) {
  const scoreTone = repository.score == null
    ? "text-slate-500 dark:text-slate-400"
    : repository.score >= 80
      ? "text-emerald-700 dark:text-emerald-300"
      : repository.score >= 50
        ? "text-amber-700 dark:text-amber-300"
        : "text-rose-700 dark:text-rose-300";

  return (
    <li className="border-b border-slate-200 py-3.5 last:border-b-0 dark:border-white/10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <a
          href={repository.url}
          target="_blank"
          rel="noreferrer"
          className="min-w-0 truncate text-sm font-semibold text-slate-800 hover:text-[#167f70] hover:underline dark:text-slate-200 dark:hover:text-[#3DBFA8]"
        >
          {repository.nameWithOwner}
        </a>
        <span className={`shrink-0 text-sm font-bold tabular-nums ${scoreTone}`}>
          {scoreLabel(repository)}
          {repository.score != null && <span className="ml-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">{repository.earnedPoints}/{repository.evaluatedPoints} pts</span>}
        </span>
      </div>
      {repository.excludedReason && (
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{repository.excludedReason}</p>
      )}
      {repository.eligibleForScore === null && (
        <p className="mt-1 text-xs text-amber-800 dark:text-amber-200">Scoring eligibility is Unknown because GitHub did not confirm repository status.</p>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {HEALTH_CHECKS.map(({ key, label }) => (
          <CheckStatus key={key} label={label} result={repository.checks[key]} />
        ))}
      </div>
    </li>
  );
}

function matchesFilter(repository: RepositoryHealthRecord, filter: Filter) {
  if (filter === "excluded") return repository.eligibleForScore === false;
  if (filter === "unknown") return repository.eligibleForScore === null || (repository.eligibleForScore === true && !repository.fullyAnalyzed);
  if (filter === "healthy") return repository.score != null && repository.score >= 80 && repository.fullyAnalyzed;
  if (filter === "needs-attention") {
    return repository.eligibleForScore === true && (
      repository.checks.readme.state === "missing" ||
      repository.checks.description.state === "missing" ||
      repository.checks.license.state === "missing" ||
      repository.checks.recentActivity.state === "missing"
    );
  }
  return true;
}

export function RepositoryHealthDashboard({ data }: { data: RepositoryHealthSummary }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sortBy, setSortBy] = useState<"name" | "score">("score");
  const couldNotFullyAnalyze = data.unvisitedRepositories == null
    ? null
    : data.repositoriesNotFullyAnalyzed + data.unknownEligibilityRepositories + data.unvisitedRepositories;
  const counts = useMemo(() => ({
    all: data.repositories.length,
    needs: data.repositories.filter((repository) => matchesFilter(repository, "needs-attention")).length,
    healthy: data.repositories.filter((repository) => matchesFilter(repository, "healthy")).length,
    unknown: data.repositories.filter((repository) => matchesFilter(repository, "unknown")).length,
    excluded: data.repositories.filter((repository) => matchesFilter(repository, "excluded")).length,
  }), [data.repositories]);
  const filteredRepositories = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return data.repositories
      .filter((repository) => matchesFilter(repository, filter))
      .filter((repository) => repository.nameWithOwner.toLowerCase().includes(normalizedQuery))
      .sort((left, right) => sortBy === "name"
        ? left.nameWithOwner.localeCompare(right.nameWithOwner)
        : (left.score == null ? 1 : right.score == null ? -1 : left.score - right.score) || left.nameWithOwner.localeCompare(right.nameWithOwner));
  }, [data.repositories, filter, query, sortBy]);
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "needs-attention", label: "Needs attention", count: counts.needs },
    { id: "healthy", label: "Healthy", count: counts.healthy },
    { id: "unknown", label: "Unknown", count: counts.unknown },
    { id: "excluded", label: "Excluded", count: counts.excluded },
  ];

  return (
    <section aria-labelledby="repository-health-title" className="rounded-2xl border border-slate-200/80 bg-white/85 p-5 shadow-sm backdrop-blur dark:border-white/10 dark:bg-[#1E293B]/85">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#167f70] dark:text-[#3DBFA8]">Maintenance dashboard</p>
          <h3 id="repository-health-title" className="mt-1 text-base font-semibold text-slate-900 dark:text-[#E2E8F0]">Repository health</h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">README, description, license, and activity across owned public repositories.</p>
        </div>
        <div className="min-w-28 rounded-xl border border-slate-200 bg-white px-3 py-2 text-right dark:border-white/10 dark:bg-[#0F172A]/50">
          <p className="text-xs text-slate-500 dark:text-slate-400">Overall health</p>
          <p className="mt-0.5 text-2xl font-semibold tabular-nums text-slate-900 dark:text-[#E2E8F0]">
            {data.overallScore == null ? "—" : `${data.overallScore.toFixed(1)}%`}
          </p>
          <p className="text-[10px] text-slate-500 dark:text-slate-400">{data.overallScore == null ? "No scored repositories" : "Mean repository score"}</p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {[
          ["Repositories found", formatCount(data.totalEligibleRepositories)],
          ["Scoring eligible", formatCount(data.healthEligibleRepositories)],
          ["Fully analyzed", formatCount(data.successfullyAnalyzedRepositories)],
          ["Needs more data", formatCount(couldNotFullyAnalyze)],
          ["Excluded", formatCount(data.excludedFromScoring)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0F172A]/50">
            <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">{label}</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900 dark:text-[#E2E8F0]">{value}</p>
          </div>
        ))}
      </div>

      <p className="mt-3 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-600 dark:border-white/10 dark:bg-[#0F172A]/50 dark:text-slate-300">
        <span className="font-semibold text-slate-800 dark:text-slate-100">Scoring:</span>{" "}
        README 40 points; description, license, and activity 20 each. Activity means a push within the last 12 months. A repository score is earned points divided by points from checks that could be evaluated. Unknown checks are left out of the denominator. Archived and empty repositories are excluded.
      </p>

      {!data.coverageComplete && (
        <div role="status" className="mt-3 rounded-xl border border-amber-300/70 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-400/20 dark:bg-amber-950/30 dark:text-amber-100">
          <p className="font-semibold">Some repository health data is Unknown</p>
          {data.coverageNotes.length > 0 && (
            <ul className="mt-1 list-disc space-y-1 pl-5 text-xs">
              {data.coverageNotes.map((note) => <li key={note}>{note}</li>)}
            </ul>
          )}
        </div>
      )}

      <div className="mt-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold text-slate-900 dark:text-[#E2E8F0]">Repository checks</h4>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">README detection checks the root, `.github/`, and `docs/` folders.</p>
          </div>
          <label className="text-xs text-slate-500 dark:text-slate-400">
            Sort by
            <select value={sortBy} onChange={(event) => setSortBy(event.target.value as "name" | "score")} className="ml-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-[#167f70]/30 dark:border-white/10 dark:bg-[#0F172A] dark:text-slate-200">
              <option value="score">Lowest score</option>
              <option value="name">Repository name</option>
            </select>
          </label>
        </div>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a repository…"
            aria-label="Find a repository"
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-[#167f70]/30 dark:border-white/10 dark:bg-[#0F172A]/60 dark:text-slate-200"
          />
          <div className="flex flex-wrap gap-1.5" aria-label="Filter repositories">
            {filters.map((item) => (
              <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)} className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition ${filter === item.id ? "border-[#167f70] bg-[#167f70] text-white dark:border-[#3DBFA8] dark:bg-[#167f70]" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-white/10 dark:bg-[#0F172A]/60 dark:text-slate-300"}`}>
                {item.label} <span className="ml-0.5 opacity-75">{item.count}</span>
              </button>
            ))}
          </div>
        </div>
        {filteredRepositories.length ? (
          <ul className="mt-3 max-h-[34rem] divide-y divide-slate-200 overflow-y-auto rounded-xl border border-slate-200 bg-white px-3 dark:divide-white/10 dark:border-white/10 dark:bg-[#0F172A]/40">
            {filteredRepositories.map((repository) => <RepositoryHealthRow key={repository.nameWithOwner} repository={repository} />)}
          </ul>
        ) : (
          <p className="mt-3 rounded-xl border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">No repositories match this filter.</p>
        )}
      </div>
    </section>
  );
}
