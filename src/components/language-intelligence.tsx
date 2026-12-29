"use client";

import type {
  LanguageIntelligenceData,
  RepositoryLanguageEntry,
} from "@/lib/types/language-intelligence";
import { RepositoryHealthDashboard } from "@/components/repository-health-dashboard";
import { getWrappedCache } from "@/lib/wrapped-cache";
import { primeWrappedDashboardLanguages } from "@/lib/github-wrapped";
import { useEffect, useMemo, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

const LANGUAGE_COLORS = [
  "#3DBFA8",
  "#4ade80",
  "#22c55e",
  "#86efac",
  "#16a34a",
  "#64748b",
];

function formatNumber(value: number) {
  return new Intl.NumberFormat().format(value);
}

function formatBytes(value: number) {
  if (value < 1024) return `${formatNumber(value)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let bytes = value;
  let unit = -1;
  do {
    bytes /= 1024;
    unit += 1;
  } while (bytes >= 1024 && unit < units.length - 1);
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(bytes)} ${units[unit]}`;
}

function getChartEntries(languages: RepositoryLanguageEntry[]) {
  const topLanguages = languages.slice(0, 5);
  const otherLanguages = languages.slice(5);
  return [
    ...topLanguages.map((language) => ({ ...language, label: language.name })),
    ...(otherLanguages.length
      ? [
          {
            name: "Others",
            label: "Others",
            bytes: otherLanguages.reduce(
              (total, language) => total + language.bytes,
              0,
            ),
            percentage: otherLanguages.reduce(
              (total, language) => total + language.percentage,
              0,
            ),
          },
        ]
      : []),
  ];
}

export function LanguageIntelligence({ username }: { username: string }) {
  const [retry, setRetry] = useState(0);
  const [requestState, setRequestState] = useState<{
    key: string;
    data: LanguageIntelligenceData | null;
    error: string | null;
  }>({ key: "", data: null, error: null });
  const requestKey = `${username}:${retry}`;
  const loading = requestState.key !== requestKey;
  const data = loading ? null : requestState.data;
  const error = loading ? null : requestState.error;
  const chartEntries = useMemo(
    () => (data ? getChartEntries(data.languages) : []),
    [data],
  );

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(
          `/api/github/${encodeURIComponent(username)}/languages`,
          { signal: controller.signal },
        );
        const result = (await response.json()) as
          | LanguageIntelligenceData
          | { error?: string };
        if (controller.signal.aborted) return;
        if (!response.ok) {
          throw new Error(
            "error" in result
              ? (result.error ?? "Language analysis failed.")
              : "Language analysis failed.",
          );
        }
        const languageData = result as LanguageIntelligenceData;
        await primeWrappedDashboardLanguages(getWrappedCache(), languageData.login, languageData.repositories);
        setRequestState({
          key: requestKey,
          data: languageData,
          error: null,
        });
      } catch (requestError) {
        if (controller.signal.aborted) return;
        setRequestState({
          key: requestKey,
          data: null,
          error:
            requestError instanceof Error
              ? requestError.message
              : "Unable to load language analysis.",
        });
      }
    })();
    return () => controller.abort();
  }, [username, retry, requestKey]);

  return (
    <div className="space-y-5">
      <section
        aria-labelledby="language-intelligence-title"
        className="rounded-2xl border border-slate-200/80 bg-white/85 p-5 shadow-sm backdrop-blur dark:border-white/10 dark:bg-[#1E293B]/85"
      >
      <div>
        <h3
          id="language-intelligence-title"
          className="text-base font-semibold text-slate-900 dark:text-[#E2E8F0]"
        >
          Language intelligence
        </h3>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Code bytes across public, owned, non-fork repositories for @{username}
          .
        </p>
      </div>

      {loading && (
        <div
          aria-label="Loading language intelligence"
          className="mt-5 animate-pulse space-y-4"
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {Array.from({ length: 3 }, (_, index) => (
              <div
                key={index}
                className="h-20 rounded-xl bg-slate-100 dark:bg-white/6"
              />
            ))}
          </div>
          <div className="h-64 rounded-xl bg-slate-100 dark:bg-white/6" />
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={() => setRetry((current) => current + 1)}
            className="mt-3 rounded-lg border border-current px-3 py-1.5 text-xs font-medium"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && data && (
        <div className="mt-5 space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0F172A]/60">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Total eligible repositories
              </p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900 dark:text-[#E2E8F0]">
                {data.totalEligibleRepositories == null
                  ? "Unavailable"
                  : formatNumber(data.totalEligibleRepositories)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0F172A]/60">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Successfully analyzed
              </p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900 dark:text-[#E2E8F0]">
                {formatNumber(data.successfullyAnalyzedRepositories)}
              </p>
            </div>
            <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0F172A]/60 sm:col-span-1">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Could not fully analyze
              </p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900 dark:text-[#E2E8F0]">
                {data.totalRepositoriesNotAnalyzed == null
                  ? "Unknown"
                  : formatNumber(data.totalRepositoriesNotAnalyzed)}
              </p>
            </div>
          </div>

          {!data.coverageComplete && (
            <div
              role="status"
              className="rounded-xl border border-amber-300/70 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-400/20 dark:bg-amber-950/30 dark:text-amber-100"
            >
              <p className="font-semibold">Repository coverage is incomplete</p>
              {data.coverageNotes.length > 0 && (
                <ul className="mt-1 list-disc space-y-1 pl-5 text-xs">
                  {data.coverageNotes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {chartEntries.length > 0 ? (
            <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(220px,0.9fr)_minmax(0,1.1fr)] md:items-center">
              <div
                className="relative h-64 min-w-0"
                aria-label="Language distribution by code bytes"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={chartEntries}
                      dataKey="bytes"
                      nameKey="label"
                      innerRadius="62%"
                      outerRadius="88%"
                      paddingAngle={2}
                      stroke="none"
                      isAnimationActive
                      animationDuration={250}
                    >
                      {chartEntries.map((entry, index) => (
                        <Cell
                          key={entry.label}
                          fill={LANGUAGE_COLORS[index % LANGUAGE_COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0F172A",
                        borderColor: "rgba(148,163,184,0.25)",
                        borderRadius: 12,
                        color: "#E2E8F0",
                      }}
                      formatter={(value, _name, item) => {
                        const entry =
                          item.payload as (typeof chartEntries)[number];
                        return [
                          `${formatBytes(Number(value))} · ${entry.percentage.toFixed(1)}%`,
                          entry.label,
                        ];
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"
                >
                  <span className="text-[10px] font-medium uppercase text-slate-500 dark:text-slate-400">
                    Analyzed bytes
                  </span>
                  <span className="mt-1 text-xl font-semibold text-slate-900 dark:text-[#E2E8F0]">
                    {formatBytes(data.totalLanguageBytes)}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-[#E2E8F0]">
                  Language share by code bytes
                </h4>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Percentages use successfully analyzed repositories only.
                </p>
                <ul aria-label="Top languages" className="mt-3 space-y-2">
                  {chartEntries.map((entry, index) => (
                    <li
                      key={entry.label}
                      className="flex items-center gap-2 text-sm"
                    >
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 shrink-0 rounded-sm"
                        style={{
                          backgroundColor:
                            LANGUAGE_COLORS[index % LANGUAGE_COLORS.length],
                        }}
                      />
                      <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-200">
                        {entry.label}
                      </span>
                      <span className="shrink-0 text-right tabular-nums text-slate-500 dark:text-slate-400">
                        {formatBytes(entry.bytes)} ·{" "}
                        {entry.percentage.toFixed(1)}%
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
              {data.successfullyAnalyzedRepositories > 0
                ? "GitHub reported no language bytes for the successfully analyzed repositories."
                : "No repositories have a complete language analysis yet."}
            </p>
          )}

          <div>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-[#E2E8F0]">
                Repository language details
              </h4>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {formatNumber(data.repositories.length)} fully analyzed
              </span>
            </div>
            {data.repositories.length > 0 ? (
              <ul className="max-h-96 divide-y divide-slate-200 overflow-y-auto rounded-xl border border-slate-200 bg-white px-3 dark:divide-white/10 dark:border-white/10 dark:bg-[#0F172A]/40">
                {data.repositories.map((repository) => (
                  <li key={repository.nameWithOwner} className="py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <a
                        href={repository.url}
                        target="_blank"
                        rel="noreferrer"
                        className="min-w-0 truncate text-sm font-medium text-slate-800 hover:text-[#167f70] hover:underline dark:text-slate-200 dark:hover:text-[#3DBFA8]"
                      >
                        {repository.nameWithOwner}
                      </a>
                      <span className="shrink-0 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        {formatBytes(repository.totalLanguageBytes)}
                      </span>
                    </div>
                    {repository.languages.length > 0 ? (
                      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                        {repository.languages.map((language) => (
                          <li
                            key={language.name}
                            className="text-xs text-slate-600 dark:text-slate-400"
                          >
                            {language.name} · {language.percentage.toFixed(1)}%
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        No language bytes reported.
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
                No repository language details are available.
              </p>
            )}
          </div>

          {data.repositoriesNotAnalyzed.length > 0 && (
            <details className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0F172A]/40">
              <summary className="cursor-pointer text-sm font-medium text-slate-800 dark:text-slate-200">
                Repositories that could not be analyzed (
                {formatNumber(data.repositoriesNotAnalyzed.length)} known)
              </summary>
              <ul className="mt-3 max-h-64 divide-y divide-slate-200 overflow-y-auto dark:divide-white/10">
                {data.repositoriesNotAnalyzed.map((repository) => (
                  <li key={repository.nameWithOwner} className="py-2 text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {repository.nameWithOwner}
                    </span>
                    <span className="mt-0.5 block text-slate-500 dark:text-slate-400">
                      {repository.reason}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      </section>
      {!loading && data && <RepositoryHealthDashboard data={data.repositoryHealth} />}
    </div>
  );
}
