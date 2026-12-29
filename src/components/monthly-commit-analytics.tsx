"use client";

import type {
  DailyContribution,
  MonthlyCommitAnalyticsData,
  MonthlyCommitStat,
  RepositoryCommitStat,
} from "@/lib/types/analytics";
import { toPng } from "html-to-image";
import { jsPDF } from "jspdf";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const MONTH_OPTIONS = [2, 3, 4, 5, 6, 8, 10, 12] as const;
const REPOSITORY_COLORS = [
  "#22c55e",
  "#16a34a",
  "#4ade80",
  "#15803d",
  "#86efac",
  "#10b981",
  "#34d399",
  "#059669",
];

function formatNumber(value: number) {
  return new Intl.NumberFormat().format(value);
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

function selectAnalyticsRange(
  data: MonthlyCommitAnalyticsData,
  months: number,
  selectedMonth: string | null,
): MonthlyCommitAnalyticsData {
  const monthlyStatistics = data.monthlyStatistics.slice(-months);
  const includedMonths = new Set(monthlyStatistics.map((month) => month.month));
  const from = `${monthlyStatistics[0]?.month ?? data.from.slice(0, 7)}-01`;
  const dailyContributions = data.dailyContributions.filter(
    (day) => day.date >= from && day.date <= data.to,
  );
  const monthlyRepositories = data.monthlyRepositoryBreakdown.filter((month) =>
    selectedMonth
      ? month.month === selectedMonth
      : includedMonths.has(month.month),
  );
  const repositories = new Map<string, RepositoryCommitStat>();
  for (const month of monthlyRepositories) {
    for (const repository of month.repositories) {
      const existing = repositories.get(repository.nameWithOwner);
      if (existing) existing.commitCount += repository.commitCount;
      else repositories.set(repository.nameWithOwner, { ...repository });
    }
  }
  const repositoryBreakdown = [...repositories.values()].sort(
    (left, right) =>
      right.commitCount - left.commitCount ||
      left.nameWithOwner.localeCompare(right.nameWithOwner),
  );
  const totalCommitContributions = monthlyStatistics.reduce(
    (total, month) => total + month.commitCount,
    0,
  );
  const bestPerformingMonth =
    monthlyStatistics.reduce<MonthlyCommitStat | null>(
      (best, month) =>
        best === null || month.commitCount > best.commitCount ? month : best,
      null,
    );
  const toDate = new Date(`${data.to}T00:00:00Z`);
  const fromDate = new Date(`${from}T00:00:00Z`);
  const dayCount =
    Math.floor((toDate.getTime() - fromDate.getTime()) / 86_400_000) + 1;

  return {
    ...data,
    months,
    from,
    dayCount,
    totalCommitContributions,
    averageMonthlyCommits: totalCommitContributions / months,
    dailyAverageCommits: dayCount ? totalCommitContributions / dayCount : 0,
    bestPerformingMonth: bestPerformingMonth?.commitCount
      ? bestPerformingMonth
      : null,
    monthlyStatistics,
    dailyContributions,
    totalContributions: dailyContributions.reduce(
      (total, day) => total + day.contributionCount,
      0,
    ),
    repositoryBreakdown,
    repositoryBreakdownLimitReached: monthlyRepositories.some(
      (month) => month.limitReached,
    ),
  };
}

function usePrefersReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reducedMotion;
}

function useCoarsePointer() {
  const [coarsePointer, setCoarsePointer] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse)");
    const update = () => setCoarsePointer(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return coarsePointer;
}

function AnimatedNumber({
  value,
  decimals = 0,
}: {
  value: number;
  decimals?: number;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const [displayValue, setDisplayValue] = useState(0);
  const hasAnimated = useRef(false);

  useEffect(() => {
    if (
      reducedMotion ||
      hasAnimated.current ||
      document.visibilityState === "hidden"
    ) {
      setDisplayValue(value);
      hasAnimated.current = true;
      return;
    }

    const start = performance.now();
    const duration = 700;
    let frame = 0;
    const animate = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const easedProgress = 1 - (1 - progress) ** 3;
      setDisplayValue(value * easedProgress);
      if (progress < 1) frame = requestAnimationFrame(animate);
      else hasAnimated.current = true;
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [reducedMotion, value]);

  return (
    <>
      {new Intl.NumberFormat(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(displayValue)}
    </>
  );
}

function buildHeatmapWeeks(data: MonthlyCommitAnalyticsData) {
  const byDate = new Map(data.dailyContributions.map((day) => [day.date, day]));
  const startDate = new Date(`${data.from}T00:00:00Z`);
  const startOffset = (startDate.getUTCDay() + 6) % 7;
  const padded: (DailyContribution | null)[] = Array.from(
    { length: startOffset },
    () => null,
  );
  for (let index = 0; index < data.dayCount; index++) {
    const date = new Date(startDate);
    date.setUTCDate(date.getUTCDate() + index);
    const key = date.toISOString().slice(0, 10);
    padded.push(
      byDate.get(key) ?? {
        date: key,
        contributionCount: 0,
        contributionLevel: "NONE",
      },
    );
  }
  while (padded.length % 7 !== 0) padded.push(null);

  const weeks: (DailyContribution | null)[][] = [];
  for (let index = 0; index < padded.length; index += 7)
    weeks.push(padded.slice(index, index + 7));
  return weeks;
}

const contributionColors: Record<
  DailyContribution["contributionLevel"],
  string
> = {
  NONE: "#172a25",
  FIRST_QUARTILE: "#14532d",
  SECOND_QUARTILE: "#15803d",
  THIRD_QUARTILE: "#22c55e",
  FOURTH_QUARTILE: "#4ade80",
};

function SummaryCard({
  label,
  value,
  detail,
  primary = false,
}: {
  label: string;
  value: number | string;
  detail: string;
  primary?: boolean;
}) {
  return (
    <div
      className={`rounded-[14px] border border-slate-200 bg-white p-4 shadow-sm transition-colors duration-200 motion-reduce:transition-none dark:border-white/10 dark:bg-[#1E293B] ${primary ? "sm:col-span-2 lg:col-span-1" : ""}`}
    >
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
        {label}
      </p>
      <p
        className={`mt-2 font-semibold tracking-tight text-slate-900 dark:text-[#E2E8F0] ${primary ? "text-3xl" : "text-xl"}`}
      >
        {typeof value === "number" ? (
          <AnimatedNumber
            value={value}
            decimals={label === "Monthly average" ? 1 : 0}
          />
        ) : (
          value
        )}
      </p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        {detail}
      </p>
    </div>
  );
}

function ContributionHeatmap({
  data,
  selectedMonth,
}: {
  data: MonthlyCommitAnalyticsData;
  selectedMonth: string | null;
}) {
  const [selectedDay, setSelectedDay] = useState<DailyContribution | null>(
    null,
  );
  const weeks = useMemo(() => buildHeatmapWeeks(data), [data]);
  const monthLabels = useMemo(
    () =>
      weeks.map((week) => {
        const firstOfMonth = week.find((day) => day?.date.endsWith("-01"));
        return firstOfMonth
          ? new Date(`${firstOfMonth.date}T00:00:00Z`).toLocaleString(
              undefined,
              { month: "short", timeZone: "UTC" },
            )
          : "";
      }),
    [weeks],
  );

  return (
    <section
      aria-labelledby="contribution-activity-title"
      className="rounded-[14px] border border-slate-200/80 bg-white/75 p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.035] dark:shadow-[0_12px_32px_rgba(2,6,23,0.14)] dark:backdrop-blur-xl"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h4
            id="contribution-activity-title"
            className="text-sm font-semibold text-slate-900 dark:text-[#E2E8F0]"
          >
            ALL CONTRIBUTIONS
          </h4>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {data.totalContributions == null
              ? "Unavailable for public-only analysis"
              : `${formatNumber(data.totalContributions)} contributions across all contribution types`}
          </p>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          Daily count · {data.from} – {data.to}
        </span>
      </div>

      <div className="mt-4 overflow-x-auto pb-2">
        <div className="min-w-130 sm:min-w-0">
          <div className="grid grid-cols-[30px_1fr] gap-x-2">
            <div aria-hidden="true" className="h-4" />
            <div
              className="grid gap-0.75"
              style={{
                gridTemplateColumns: `repeat(${weeks.length}, minmax(8px, 1fr))`,
              }}
            >
              {monthLabels.map((label, index) => (
                <span
                  key={`month-${index}`}
                  className="h-4 whitespace-nowrap text-[10px] leading-4 text-slate-500 dark:text-slate-400"
                >
                  {label}
                </span>
              ))}
            </div>
            <div className="grid grid-rows-7 gap-0.75 text-[9px] leading-2.75 text-slate-400">
              <span>Mon</span>
              <span />
              <span>Wed</span>
              <span />
              <span>Fri</span>
              <span />
              <span />
            </div>
            <div
              className="grid gap-0.75"
              style={{
                gridTemplateColumns: `repeat(${weeks.length}, minmax(8px, 1fr))`,
              }}
            >
              {weeks.map((week, weekIndex) => (
                <div
                  key={`week-${weekIndex}`}
                  className="grid grid-rows-7 gap-0.75"
                >
                  {week.map((day, dayIndex) =>
                    day ? (
                      <button
                        key={day.date}
                        type="button"
                        title={`${formatDate(day.date)}: ${formatNumber(day.contributionCount)} contributions`}
                        aria-label={`${formatDate(day.date)}: ${day.contributionCount} contributions`}
                        aria-pressed={selectedDay?.date === day.date}
                        onClick={() =>
                          setSelectedDay((current) =>
                            current?.date === day.date ? null : day,
                          )
                        }
                        className="aspect-square min-h-2.25 min-w-2 rounded-[3px] transition-transform duration-150 hover:scale-125 hover:ring-1 hover:ring-[#3DBFA8] focus-visible:outline-2 focus-visible:outline-[#3DBFA8] motion-reduce:transition-none"
                        style={{
                          backgroundColor:
                            contributionColors[day.contributionLevel],
                          opacity:
                            selectedMonth &&
                            day.date.slice(0, 7) !== selectedMonth
                              ? 0.28
                              : 1,
                          outline:
                            selectedMonth === day.date.slice(0, 7)
                              ? "1px solid #3DBFA8"
                              : undefined,
                        }}
                      />
                    ) : (
                      <span
                        key={`empty-${weekIndex}-${dayIndex}`}
                        className="invisible aspect-square min-h-2.25 min-w-2"
                      />
                    ),
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
        <span>
          GitHub contribution-calendar totals; these are not commit counts.
        </span>
        <div
          className="flex items-center gap-1"
          aria-label="Contribution intensity legend"
        >
          <span>Less</span>
          {(
            [
              "NONE",
              "FIRST_QUARTILE",
              "SECOND_QUARTILE",
              "THIRD_QUARTILE",
              "FOURTH_QUARTILE",
            ] as const
          ).map((level) => (
            <span
              key={level}
              className="h-3 w-3 rounded-[3px]"
              style={{ backgroundColor: contributionColors[level] }}
            />
          ))}
          <span>More</span>
        </div>
      </div>
      {selectedDay && (
        <p
          aria-live="polite"
          className="mt-2 text-xs font-medium text-slate-600 dark:text-slate-300"
        >
          {formatDate(selectedDay.date)} ·{" "}
          {formatNumber(selectedDay.contributionCount)} all contributions
        </p>
      )}
    </section>
  );
}

function MonthlyChart({
  data,
  selectedMonth,
  onSelectMonth,
}: {
  data: MonthlyCommitAnalyticsData;
  selectedMonth: string | null;
  onSelectMonth: (month: string) => void;
}) {
  const gradientId = useId().replace(/:/g, "");
  const reducedMotion = usePrefersReducedMotion();
  const coarsePointer = useCoarsePointer();
  return (
    <section
      aria-labelledby="monthly-chart-title"
      className="rounded-[14px] border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1E293B]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4
            id="monthly-chart-title"
            className="text-sm font-semibold text-slate-900 dark:text-[#E2E8F0]"
          >
            Monthly commit contributions
          </h4>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            GitHub-attributed commits in public repositories owned by this
            profile.
          </p>
        </div>
        {selectedMonth && (
          <button
            type="button"
            onClick={() => onSelectMonth(selectedMonth)}
            className="rounded-lg border border-[#3DBFA8] px-3 py-1.5 text-xs font-medium text-[#167f70] transition-colors hover:bg-[#3DBFA8]/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3DBFA8] dark:text-[#3DBFA8]"
          >
            Clear
          </button>
        )}
      </div>
      <div className="mt-3 h-85 min-w-0 sm:h-95">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            accessibilityLayer
            data={data.monthlyStatistics}
            margin={{ top: 16, right: 12, left: 0, bottom: 8 }}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4ade80" />
                <stop offset="100%" stopColor="#15803d" />
              </linearGradient>
            </defs>
            <CartesianGrid
              strokeDasharray="3 3"
              stroke="var(--chart-grid, #e2e8f0)"
              vertical={false}
            />
            <XAxis
              dataKey="label"
              tickFormatter={(label: string) => label.split(" ")[0]}
              tick={{ fill: "var(--chart-text, #64748b)", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              allowDecimals={false}
              width={42}
              tick={{ fill: "var(--chart-text, #64748b)", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              trigger={coarsePointer ? "click" : "hover"}
              cursor={{ fill: "rgba(61, 191, 168, 0.10)" }}
              contentStyle={{
                backgroundColor: "#0F172A",
                borderColor: "rgba(148,163,184,0.25)",
                borderRadius: 12,
                color: "#E2E8F0",
              }}
              labelStyle={{ color: "#E2E8F0" }}
              formatter={(value) => [
                formatNumber(Number(value)),
                "Commit contributions",
              ]}
            />
            <Bar
              dataKey="commitCount"
              name="Commit contributions"
              fill={`url(#${gradientId})`}
              radius={[6, 6, 0, 0]}
              activeBar={{ fill: "#3DBFA8" }}
              isAnimationActive={!reducedMotion}
              animationDuration={250}
            >
              {data.monthlyStatistics.map((month) => (
                <Cell
                  key={month.month}
                  data-month={month.month}
                  fill={
                    selectedMonth === month.month
                      ? "#3DBFA8"
                      : `url(#${gradientId})`
                  }
                  cursor="pointer"
                  onClick={() => onSelectMonth(month.month)}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <style jsx>{`
        :global(.dark) {
          --chart-grid: rgba(148, 163, 184, 0.18);
          --chart-text: #94a3b8;
        }
      `}</style>
    </section>
  );
}

function MonthlyTable({ data }: { data: MonthlyCommitAnalyticsData }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200/80 dark:border-zinc-800">
      <table className="w-full min-w-105 text-left text-sm">
        <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900/70 dark:text-zinc-400">
          <tr>
            <th className="px-4 py-3 font-medium">Month</th>
            <th className="px-4 py-3 text-right font-medium">Commit count</th>
            <th className="px-4 py-3 text-right font-medium">Percentage</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {data.monthlyStatistics.map((month) => (
            <tr key={month.month} className="bg-white dark:bg-zinc-950/40">
              <th
                scope="row"
                className="px-4 py-3 font-medium text-zinc-800 dark:text-zinc-200"
              >
                {month.label}
              </th>
              <td className="px-4 py-3 text-right tabular-nums text-zinc-700 dark:text-zinc-300">
                {formatNumber(month.commitCount)}
              </td>
              <td className="px-4 py-3 text-right tabular-nums text-zinc-500 dark:text-zinc-400">
                {data.totalCommitContributions
                  ? `${((month.commitCount / data.totalCommitContributions) * 100).toFixed(1)}%`
                  : "0.0%"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type RepositoryDonutSlice = { name: string; url?: string; commitCount: number };

function RepositoryBreakdown({
  data,
  selectedMonth,
}: {
  data: MonthlyCommitAnalyticsData;
  selectedMonth: string | null;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const coarsePointer = useCoarsePointer();
  const repositoryTotal = data.repositoryBreakdown.reduce(
    (total, repository) => total + repository.commitCount,
    0,
  );
  const topRepositories = data.repositoryBreakdown
    .filter((repository) => repository.commitCount > 0)
    .slice(0, 5);
  const otherRepositories = data.repositoryBreakdown
    .filter((repository) => repository.commitCount > 0)
    .slice(5);
  const donutSlices: RepositoryDonutSlice[] = [
    ...topRepositories.map((repository) => ({
      name: repository.nameWithOwner,
      url: repository.url,
      commitCount: repository.commitCount,
    })),
    ...(otherRepositories.length
      ? [
          {
            name: "Others",
            commitCount: otherRepositories.reduce(
              (total, repository) => total + repository.commitCount,
              0,
            ),
          },
        ]
      : []),
  ];
  const monthLabel = data.monthlyStatistics.find(
    (month) => month.month === selectedMonth,
  )?.label;
  return (
    <section
      aria-labelledby="repository-breakdown-title"
      className="rounded-[14px] border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#1E293B]"
    >
      <div className="mb-3">
        <h4
          id="repository-breakdown-title"
          className="text-sm font-semibold text-slate-900 dark:text-[#E2E8F0]"
        >
          {monthLabel
            ? `Repository commits · ${monthLabel}`
            : "Repository commits"}
        </h4>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Top 5 listed repositories plus Others. Shares are based on
          repositories returned by GitHub.
        </p>
        {data.repositoryBreakdownLimitReached && (
          <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-300">
            GitHub could not confirm complete public repository history; totals
            may be incomplete.
          </p>
        )}
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Only public repositories owned by this profile are included. Counts
          use default-branch history; commits GitHub cannot match to this user
          may be omitted.
        </p>
      </div>
      {donutSlices.length && repositoryTotal > 0 ? (
        <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(180px,0.8fr)_minmax(0,1.2fr)] md:items-center">
          <div
            className="relative h-56 min-w-0"
            aria-label="Repository commit distribution donut chart"
          >
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={donutSlices}
                  dataKey="commitCount"
                  nameKey="name"
                  innerRadius="62%"
                  outerRadius="88%"
                  paddingAngle={2}
                  stroke="none"
                  isAnimationActive={!reducedMotion}
                  animationDuration={250}
                >
                  {donutSlices.map((slice, index) => (
                    <Cell
                      key={slice.name}
                      fill={REPOSITORY_COLORS[index % REPOSITORY_COLORS.length]}
                    />
                  ))}
                </Pie>
                <Tooltip
                  trigger={coarsePointer ? "click" : "hover"}
                  contentStyle={{
                    backgroundColor: "#0F172A",
                    borderColor: "rgba(148,163,184,0.25)",
                    borderRadius: 12,
                    color: "#E2E8F0",
                  }}
                  formatter={(value, _name, item) => {
                    const repository = item.payload as RepositoryDonutSlice;
                    const percentage = repositoryTotal
                      ? (repository.commitCount / repositoryTotal) * 100
                      : 0;
                    return [
                      `${formatNumber(Number(value))} commits · ${percentage.toFixed(1)}%`,
                      repository.name,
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
                Listed commits
              </span>
              <span className="mt-1 text-xl font-semibold tabular-nums text-slate-900 dark:text-[#E2E8F0]">
                {formatNumber(repositoryTotal)}
              </span>
            </div>
          </div>
          <ul
            aria-label="Repository commit distribution legend"
            className="max-h-64 min-w-0 space-y-2 overflow-y-auto pr-1"
          >
            {donutSlices.map((slice, index) => {
              const percentage = (slice.commitCount / repositoryTotal) * 100;
              return (
                <li
                  key={slice.name}
                  className="flex min-w-0 items-center gap-2 text-xs"
                >
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-sm"
                    style={{
                      backgroundColor:
                        REPOSITORY_COLORS[index % REPOSITORY_COLORS.length],
                    }}
                  />
                  {slice.url ? (
                    <a
                      href={slice.url}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 flex-1 truncate font-medium text-slate-700 hover:text-[#3DBFA8] hover:underline dark:text-slate-200 dark:hover:text-[#3DBFA8]"
                    >
                      {slice.name}
                    </a>
                  ) : (
                    <span className="min-w-0 flex-1 truncate font-medium text-slate-700 dark:text-slate-200">
                      {slice.name}
                    </span>
                  )}
                  <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">
                    {formatNumber(slice.commitCount)} · {percentage.toFixed(1)}%
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
          {data.repositoryBreakdown.length
            ? "GitHub returned no repository commits in this selection."
            : "GitHub did not return repository-level commit data for this selection."}
        </p>
      )}
    </section>
  );
}

function downloadDataUrl(dataUrl: string, filename: string) {
  const link = document.createElement("a");
  link.download = filename;
  link.href = dataUrl;
  link.click();
}

export function MonthlyCommitAnalytics({ username }: { username: string }) {
  const [months, setMonths] = useState<number>(4);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [requestState, setRequestState] = useState<{
    key: string;
    data: MonthlyCommitAnalyticsData | null;
    error: string | null;
  }>({ key: "", data: null, error: null });
  const [exporting, setExporting] = useState<"png" | "pdf" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const reportRef = useRef<HTMLDivElement>(null);
  const requestKey = `${username}:${retryCount}`;
  const loading = requestState.key !== requestKey;
  const baseData = loading ? null : requestState.data;
  const data = useMemo(
    () =>
      baseData ? selectAnalyticsRange(baseData, months, selectedMonth) : null,
    [baseData, months, selectedMonth],
  );
  const error = loading ? null : requestState.error;

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        const response = await fetch(
          `/api/github/${encodeURIComponent(username)}/analytics`,
          {
            signal: controller.signal,
          },
        );
        const result = (await response.json()) as
          | MonthlyCommitAnalyticsData
          | { error?: string };
        if (controller.signal.aborted) return;
        if (!response.ok)
          throw new Error(
            "error" in result
              ? result.error || "Analytics request failed."
              : "Analytics request failed.",
          );
        setRequestState({
          key: requestKey,
          data: result as MonthlyCommitAnalyticsData,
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
              : "Unable to load commit analytics.",
        });
      }
    })();

    return () => controller.abort();
  }, [username, requestKey]);

  async function exportReport(format: "png" | "pdf") {
    if (!reportRef.current) return;
    setExporting(format);
    setExportError(null);
    try {
      const image = await toPng(reportRef.current, {
        cacheBust: true,
        pixelRatio: 2,
      });
      const filename = `${username}-${months}-month-commit-analytics`;
      if (format === "png") {
        downloadDataUrl(image, `${filename}.png`);
      } else {
        const pdf = new jsPDF({
          orientation: "portrait",
          unit: "mm",
          format: "a4",
        });
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();
        const imageHeight =
          (reportRef.current.offsetHeight / reportRef.current.offsetWidth) *
          pageWidth;
        const pageCount = Math.max(1, Math.ceil(imageHeight / pageHeight));
        for (let page = 0; page < pageCount; page++) {
          if (page > 0) pdf.addPage();
          pdf.addImage(
            image,
            "PNG",
            0,
            -page * pageHeight,
            pageWidth,
            imageHeight,
          );
        }
        pdf.save(`${filename}.pdf`);
      }
    } catch (exportFailure) {
      setExportError(
        exportFailure instanceof Error
          ? exportFailure.message
          : "Unable to export the analytics report.",
      );
    } finally {
      setExporting(null);
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white/90 shadow-sm dark:border-white/10 dark:bg-[#0F172A]">
      <div className="flex flex-col gap-4 border-b border-slate-200/80 px-5 py-4 dark:border-white/10 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-[#E2E8F0]">
            Monthly commit analytics
          </h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Calendar-month commit contributions for @{username}
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:items-end">
          <div
            role="group"
            aria-label="Analytics date range"
            className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-white/10 dark:bg-white/4"
          >
            {MONTH_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={months === option}
                onClick={() => {
                  setMonths(option);
                  setSelectedMonth(null);
                }}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3DBFA8] ${months === option ? "bg-[#3DBFA8] text-[#0F172A] shadow-sm" : "text-slate-600 hover:text-[#167f70] dark:text-slate-300 dark:hover:text-[#3DBFA8]"}`}
              >
                {option} Months
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!data || loading || exporting !== null}
              onClick={() => void exportReport("png")}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-[#3DBFA8] hover:text-[#167f70] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/15 dark:text-slate-200 dark:hover:border-[#3DBFA8] dark:hover:text-[#3DBFA8]"
            >
              {exporting === "png" ? "Preparing…" : "Download PNG"}
            </button>
            <button
              type="button"
              disabled={!data || loading || exporting !== null}
              onClick={() => void exportReport("pdf")}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-[#3DBFA8] hover:text-[#167f70] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/15 dark:text-slate-200 dark:hover:border-[#3DBFA8] dark:hover:text-[#3DBFA8]"
            >
              {exporting === "pdf" ? "Preparing…" : "Download PDF"}
            </button>
          </div>
        </div>
      </div>

      {exportError && (
        <p
          role="alert"
          className="px-5 pt-4 text-sm text-red-700 dark:text-red-300"
        >
          {exportError}
        </p>
      )}
      {loading && (
        <div
          aria-label="Loading monthly commit analytics"
          className="animate-pulse space-y-4 p-5"
        >
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {MONTH_OPTIONS.slice(0, 4).map((option) => (
              <div
                key={option}
                className="h-24 rounded-[14px] bg-slate-100 dark:bg-white/6"
              />
            ))}
          </div>
          <div className="h-64 rounded-[14px] bg-slate-100 dark:bg-white/6" />
          <div className="h-36 rounded-[14px] bg-slate-100 dark:bg-white/6" />
        </div>
      )}
      {!loading && error && (
        <div className="m-5 rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
          <p>{error}</p>
          <p className="mt-1 text-xs opacity-80">
            Analytics needs a valid server-side GITHUB_TOKEN with access to
            GitHub GraphQL.
          </p>
          <button
            type="button"
            onClick={() => setRetryCount((value) => value + 1)}
            className="mt-3 rounded-lg border border-current px-3 py-1.5 text-xs font-medium"
          >
            Retry
          </button>
        </div>
      )}
      {!loading && data && (
        <div
          ref={reportRef}
          className="space-y-5 bg-white p-5 transition-opacity duration-200 motion-reduce:transition-none dark:bg-[#0F172A]"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h4 className="text-base font-semibold text-slate-900 dark:text-[#E2E8F0]">
                @{data.login} · {data.months}-month report
              </h4>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {formatDate(data.from)} – {formatDate(data.to)} · current month
                to date
              </p>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Source: GitHub GraphQL contribution data
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white/75 p-5 shadow-sm dark:border-white/10 dark:bg-white/4.5 dark:shadow-[0_12px_32px_rgba(2,6,23,0.16)] dark:backdrop-blur-xl">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Developer insight
            </p>
            {data.bestPerformingMonth ? (
              <p className="mt-2 text-xl font-semibold leading-snug text-slate-900 dark:text-[#E2E8F0] sm:text-2xl">
                <AnimatedNumber value={data.totalCommitContributions} /> commit
                contributions in the last {data.months} months.{" "}
                {data.bestPerformingMonth.label} was @{data.login}&apos;s
                busiest month.
              </p>
            ) : (
              <p className="mt-2 text-xl font-semibold leading-snug text-slate-900 dark:text-[#E2E8F0] sm:text-2xl">
                <AnimatedNumber value={data.totalCommitContributions} /> commit
                contributions in the last {data.months} months. No month has
                recorded commits yet.
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <SummaryCard
              primary
              label="Total commit contributions"
              value={data.totalCommitContributions}
              detail="Public owned non-fork repositories"
            />
            <SummaryCard
              label="Monthly average"
              value={data.averageMonthlyCommits}
              detail="Selected months, current month to date"
            />
            <SummaryCard
              label="Best month"
              value={data.bestPerformingMonth?.label ?? "No commits"}
              detail={
                data.bestPerformingMonth
                  ? `${formatNumber(data.bestPerformingMonth.commitCount)} commit contributions`
                  : "No commit contributions in this period"
              }
            />
            <SummaryCard
              label="Active contribution days"
              value={
                data.dailyContributionCalendarAvailable
                  ? data.dailyContributions.filter(
                      (day) => day.contributionCount > 0,
                    ).length
                  : "Unavailable"
              }
              detail={
                data.dailyContributionCalendarAvailable
                  ? "Days with any contribution activity"
                  : "GitHub's calendar may include private activity"
              }
            />
          </div>

          <MonthlyChart
            data={data}
            selectedMonth={selectedMonth}
            onSelectMonth={(month) =>
              setSelectedMonth((current) => (current === month ? null : month))
            }
          />
          {data.dailyContributionCalendarAvailable ? (
            <ContributionHeatmap
              key={`${months}:${selectedMonth ?? "all"}`}
              data={data}
              selectedMonth={selectedMonth}
            />
          ) : (
            <section
              aria-label="Daily contribution calendar unavailable"
              className="rounded-[14px] border border-slate-200/80 bg-white/75 p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.035] dark:shadow-[0_12px_32px_rgba(2,6,23,0.14)] dark:backdrop-blur-xl"
            >
              <h4 className="text-sm font-semibold text-slate-900 dark:text-[#E2E8F0]">
                Daily contribution calendar unavailable
              </h4>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                GitHub&apos;s calendar can include private activity and has no
                public-repository-only filter. Daily counts are withheld to
                avoid exposing private contribution data.
              </p>
            </section>
          )}

          <section aria-labelledby="monthly-statistics-title">
            <h4
              id="monthly-statistics-title"
              className="mb-3 text-sm font-semibold text-slate-900 dark:text-[#E2E8F0]"
            >
              Monthly commit statistics
            </h4>
            <MonthlyTable data={data} />
          </section>

          <RepositoryBreakdown data={data} selectedMonth={selectedMonth} />
          <p className="text-[10px] text-slate-500 dark:text-slate-400">
            GitHub GraphQL API quota:{" "}
            {data.rateLimit.remaining == null
              ? "unavailable"
              : `${formatNumber(data.rateLimit.remaining)} points remaining`}
            {data.rateLimit.limit != null &&
              ` of ${formatNumber(data.rateLimit.limit)}`}
            {data.rateLimit.remaining != null &&
              data.rateLimit.remaining < 20 &&
              " · running low"}
          </p>
          <p className="border-t border-slate-200 pt-3 text-[10px] leading-relaxed text-slate-500 dark:border-white/10 dark:text-slate-400">
            Monthly totals count matching authorship in default-branch histories
            of public, owned, non-fork repositories. Repositories are paginated
            in batches; profiles exceeding the safety limit return no partial
            report. Daily contribution calendars are withheld because GitHub may
            include private activity.
          </p>
        </div>
      )}
    </section>
  );
}
