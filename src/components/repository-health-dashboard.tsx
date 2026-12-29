"use client";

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

function formatCount(value: number | null) {
  return value == null ? "Unknown" : new Intl.NumberFormat().format(value);
}

function CheckStatus({ label, result }: { label: string; result: HealthCheckResult }) {
  const stateClasses = {
    present: "border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200",
    missing: "border-slate-300 bg-slate-100 text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-300",
    unknown: "border-amber-400/40 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-100",
  }[result.state];
  const detail = result.state === "unknown"
    ? "Unknown"
    : result.state === "present"
      ? `Present · +${result.points}`
      : "Missing · +0";

  return (
    <div className={`min-w-0 rounded-lg border px-2 py-1.5 ${stateClasses}`}>
      <p className="truncate text-[10px] font-medium opacity-80">{label}</p>
      <p className="mt-0.5 text-xs font-semibold">{detail}</p>
    </div>
  );
}

function RepositoryHealthRow({ repository }: { repository: RepositoryHealthRecord }) {
  const scoreLabel = repository.score == null
    ? repository.eligibleForScore === true
      ? "Not enough data"
      : "Not scored"
    : `${repository.score.toFixed(1)}%`;

  return (
    <li className="border-b border-slate-200 py-3 last:border-b-0 dark:border-white/10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <a
          href={repository.url}
          target="_blank"
          rel="noreferrer"
          className="min-w-0 truncate text-sm font-medium text-slate-800 hover:text-[#167f70] hover:underline dark:text-slate-200 dark:hover:text-[#3DBFA8]"
        >
          {repository.nameWithOwner}
        </a>
        <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
          {scoreLabel}
          {repository.score != null && ` · ${repository.earnedPoints}/${repository.evaluatedPoints} known points`}
        </span>
      </div>
      {repository.excludedReason && (
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{repository.excludedReason}</p>
      )}
      {repository.eligibleForScore === null && (
        <p className="mt-1 text-xs text-amber-800 dark:text-amber-200">Scoring eligibility is Unknown.</p>
      )}
      {repository.eligibleForScore === true && (
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {HEALTH_CHECKS.map(({ key, label }) => (
            <CheckStatus key={key} label={label} result={repository.checks[key]} />
          ))}
        </div>
      )}
    </li>
  );
}

export function RepositoryHealthDashboard({ data }: { data: RepositoryHealthSummary }) {
  const couldNotFullyAnalyze = data.unvisitedRepositories == null
    ? null
    : data.repositoriesNotFullyAnalyzed + data.unknownEligibilityRepositories + data.unvisitedRepositories;

  return (
    <section aria-labelledby="repository-health-title" className="rounded-2xl border border-slate-200/80 bg-white/85 p-5 shadow-sm backdrop-blur dark:border-white/10 dark:bg-[#1E293B]/85">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="repository-health-title" className="text-base font-semibold text-slate-900 dark:text-[#E2E8F0]">Repository health</h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Public repositories owned by this profile; forks are excluded.</p>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-500 dark:text-slate-400">Overall health</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900 dark:text-[#E2E8F0]">
            {data.overallScore == null ? "Not enough data" : `${data.overallScore.toFixed(1)}%`}
          </p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0F172A]/50">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total eligible repositories</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900 dark:text-[#E2E8F0]">{formatCount(data.totalEligibleRepositories)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0F172A]/50">
          <p className="text-xs text-slate-500 dark:text-slate-400">Eligible for score</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900 dark:text-[#E2E8F0]">{formatCount(data.healthEligibleRepositories)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0F172A]/50">
          <p className="text-xs text-slate-500 dark:text-slate-400">Successfully analyzed</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900 dark:text-[#E2E8F0]">{formatCount(data.successfullyAnalyzedRepositories)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0F172A]/50">
          <p className="text-xs text-slate-500 dark:text-slate-400">Could not fully analyze</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900 dark:text-[#E2E8F0]">{formatCount(couldNotFullyAnalyze)}</p>
        </div>
        <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0F172A]/50 sm:col-span-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">Excluded · archived or empty</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900 dark:text-[#E2E8F0]">{formatCount(data.excludedFromScoring)}</p>
        </div>
      </div>

      <p className="mt-4 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-600 dark:border-white/10 dark:bg-[#0F172A]/50 dark:text-slate-300">
        <span className="font-semibold text-slate-800 dark:text-slate-100">Scoring formula:</span>{" "}
        README 40, description 20, license 20, and pushed within 12 months 20. Per repository: earned points ÷ points for successfully evaluated checks × 100. Overall: arithmetic mean of valid repository scores. Unknown checks are excluded from the denominator, never treated as missing. Archived and empty repositories are not scored.
      </p>

      {!data.coverageComplete && (
        <div role="status" className="mt-3 rounded-xl border border-amber-300/70 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-400/20 dark:bg-amber-950/30 dark:text-amber-100">
          <p className="font-semibold">Repository health coverage is incomplete</p>
          {data.coverageNotes.length > 0 && (
            <ul className="mt-1 list-disc space-y-1 pl-5 text-xs">
              {data.coverageNotes.map((note) => <li key={note}>{note}</li>)}
            </ul>
          )}
        </div>
      )}

      <div className="mt-4">
        <h4 className="text-sm font-semibold text-slate-900 dark:text-[#E2E8F0]">Repository checks</h4>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">README search checks the root, `.github/`, and `docs/` before reporting Missing.</p>
        {data.repositories.length > 0 ? (
          <ul className="mt-3 max-h-128 divide-y divide-slate-200 overflow-y-auto rounded-xl border border-slate-200 bg-white px-3 dark:divide-white/10 dark:border-white/10 dark:bg-[#0F172A]/40">
            {data.repositories.map((repository) => <RepositoryHealthRow key={repository.nameWithOwner} repository={repository} />)}
          </ul>
        ) : (
          <p className="mt-3 rounded-xl border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">No repository health records are available.</p>
        )}
      </div>
    </section>
  );
}