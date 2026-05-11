type Props = {
  remaining: number | null;
  limit: number | null;
  reset: number | null;
};

export function RateLimitBanner({ remaining, limit, reset }: Props) {
  if (remaining == null || limit == null) return null;

  const low = remaining < 15;
  const resetDate = reset ? new Date(reset) : null;

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm ${
        low
          ? "border-amber-300/80 bg-amber-50 text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-100"
          : "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-300"
      }`}
    >
      <span>
        GitHub API: <strong>{remaining}</strong> / {limit} requests left
        {low ? " — consider adding GITHUB_TOKEN for 5k/hr." : ""}
      </span>
      {resetDate && (
        <span className="text-xs opacity-80">Resets {resetDate.toLocaleString()}</span>
      )}
    </div>
  );
}
