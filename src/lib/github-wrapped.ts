import { getWrappedCache, wrappedCacheKey, type WrappedCache } from "./wrapped-cache.ts";

export type WrappedRepository = {
  id: number;
  name: string;
  html_url: string;
  description: string | null;
  language: string | null;
  stargazers_count: number;
  pushed_at: string | null;
  default_branch?: string;
};

export type WrappedDay = { date: string; count: number };
export type RateLimitState = {
  limit: number | null;
  remaining: number | null;
  resetAt: number | null;
  retryAfterAt: number | null;
  status: "available" | "headers-unavailable" | "primary-exhausted" | "secondary-limited" | "http-403" | "http-429" | "network-error";
  observedAt: number | null;
  lastSuccessfulFetchAt: number | null;
  message: string;
};

export type WrappedData = {
  username: string;
  name: string | null;
  avatarUrl: string;
  year: number;
  publicRepositoryCount: number;
  repositories: WrappedRepository[];
  repositoriesScanned: number;
  repoListMayBeIncomplete: boolean;
  commitsFound: number;
  activityAvailable: boolean;
  commitRepositoriesScanned: number;
  days: WrappedDay[];
  languages: { name: string; bytes: number; percentage: number }[];
  languageRepositoriesScanned: number;
  monthlyCommits: number[];
  weekdayCommits: number[];
  longestObservedStreak: number;
  mostActiveMonth: { label: string; commits: number } | null;
  mostActiveWeekday: { label: string; commits: number } | null;
  notes: string[];
  partial: boolean;
  dataFreshnessAt: number | null;
  lastSuccessfulFetchAt: number | null;
};

export type WrappedCacheStatus = "fresh" | "stale" | "collected" | "partial" | "blocked";
export type WrappedLoadResult = {
  data: WrappedData;
  cacheStatus: WrappedCacheStatus;
  cachedAt: number;
  cacheAgeMs: number;
  cacheAvailable: "indexeddb" | "sessionStorage" | "unavailable";
  rateLimit: RateLimitState;
  message: string;
};

type GitHubUser = { login: string; name: string | null; avatar_url: string; public_repos: number };
type GitHubRepository = WrappedRepository & { fork?: boolean; archived?: boolean; owner?: { login?: string }; visibility?: string };
type GitHubCommit = { author?: { login?: string } | null; commit?: { author?: { date?: string | null } | null } };
type CommitStats = { commits: { login: string | null; date: string | null }[]; capped: boolean };
type RepositoryCache = { repositories: WrappedRepository[]; listMayBeIncomplete: boolean };
type Resource<T> = { value: T | null; savedAt: number | null; stale: boolean; error: Error | null; blocked: boolean };

const API = "https://api.github.com";
export const WRAPPED_REPOSITORIES_TO_SCAN = 20;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const EMPTY_RATE_LIMIT: RateLimitState = { limit: null, remaining: null, resetAt: null, retryAfterAt: null, status: "headers-unavailable", observedAt: null, lastSuccessfulFetchAt: null, message: "No rate-limit response has been observed in this tab." };

function headers(): HeadersInit {
  return { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
}

function parseRetryAfter(value: string | null, now: number) {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return now + seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? date : null;
}

function updateRateLimit(previous: RateLimitState, response: Response, now = Date.now()): RateLimitState {
  const limitHeader = response.headers.get("x-ratelimit-limit");
  const remainingHeader = response.headers.get("x-ratelimit-remaining");
  const resetHeader = response.headers.get("x-ratelimit-reset");
  const retryAfterAt = parseRetryAfter(response.headers.get("retry-after"), now);
  const limit = limitHeader == null ? previous.limit : Number(limitHeader);
  const remaining = remainingHeader == null ? previous.remaining : Number(remainingHeader);
  const resetSeconds = resetHeader == null ? null : Number(resetHeader);
  const resetAt = resetSeconds == null || !Number.isFinite(resetSeconds) ? previous.resetAt : resetSeconds * 1000;
  let status: RateLimitState["status"] = "available";
  let message = "GitHub API is available.";
  if (response.status === 429) {
    const retryAt = retryAfterAt ?? now + 60_000;
    status = remaining === 0 ? "primary-exhausted" : "secondary-limited";
    message = remaining === 0 ? "GitHub's primary REST limit is exhausted." : "GitHub returned HTTP 429; requests are paused to respect a secondary or temporary rate limit.";
    return { limit: Number.isFinite(limit) ? limit : previous.limit, remaining: Number.isFinite(remaining) ? remaining : previous.remaining, resetAt, retryAfterAt: retryAt, status, observedAt: now, lastSuccessfulFetchAt: response.ok ? now : previous.lastSuccessfulFetchAt, message };
  } else if (response.status === 403 && remaining === 0) {
    status = "primary-exhausted";
    message = "GitHub's primary REST limit is exhausted.";
  } else if (response.status === 403) {
    status = "secondary-limited";
    message = retryAfterAt ? "GitHub returned HTTP 403 with Retry-After; requests are paused." : "GitHub returned HTTP 403. Requests are paused to avoid repeated calls.";
    return { limit: Number.isFinite(limit) ? limit : previous.limit, remaining: Number.isFinite(remaining) ? remaining : previous.remaining, resetAt, retryAfterAt: retryAfterAt ?? now + 60_000, status, observedAt: now, lastSuccessfulFetchAt: previous.lastSuccessfulFetchAt, message };
  } else if (remaining === 0) {
    status = "primary-exhausted";
    message = "GitHub reports no REST requests remaining.";
  } else if (limitHeader == null && remainingHeader == null && resetHeader == null) {
    status = "headers-unavailable";
    message = "GitHub did not expose rate-limit headers on this response.";
  }
  return { limit: Number.isFinite(limit) ? limit : previous.limit, remaining: Number.isFinite(remaining) ? remaining : previous.remaining, resetAt, retryAfterAt, status, observedAt: now, lastSuccessfulFetchAt: response.ok ? now : previous.lastSuccessfulFetchAt, message };
}

export class WrappedApiError extends Error {
  readonly status: number | null;
  readonly rateLimited: boolean;
  readonly rateLimit: RateLimitState;
  constructor(message: string, status: number | null, rateLimited: boolean, rateLimit: RateLimitState) {
    super(message);
    this.name = "WrappedApiError";
    this.status = status;
    this.rateLimited = rateLimited;
    this.rateLimit = rateLimit;
  }
}

function isBlocked(rate: RateLimitState, now = Date.now()) {
  if (rate.status === "primary-exhausted" || rate.remaining === 0) return rate.resetAt == null || rate.resetAt > now;
  if (rate.status === "secondary-limited" || rate.status === "http-429" || rate.status === "http-403") {
    return (rate.retryAfterAt ?? rate.resetAt ?? 0) > now || rate.retryAfterAt == null;
  }
  return false;
}

function parseLinkHasNext(link: string | null) {
  return link?.split(",").some((part) => /rel="next"/.test(part)) ?? false;
}

function longestStreak(dates: string[]) {
  let longest = 0; let running = 0; let previous = "";
  for (const date of [...new Set(dates)].sort()) {
    const day = new Date(`${date}T00:00:00Z`);
    const prior = previous ? new Date(`${previous}T00:00:00Z`) : null;
    running = prior && day.getTime() - prior.getTime() === 86_400_000 ? running + 1 : 1;
    longest = Math.max(longest, running); previous = date;
  }
  return longest;
}

function publicUser(user: GitHubUser): GitHubUser {
  return { login: user.login, name: user.name ?? null, avatar_url: user.avatar_url, public_repos: user.public_repos };
}

function publicRepository(repo: GitHubRepository): WrappedRepository {
  return { id: repo.id, name: repo.name, html_url: repo.html_url, description: repo.description ?? null, language: repo.language ?? null, stargazers_count: repo.stargazers_count, pushed_at: repo.pushed_at ?? null, default_branch: repo.default_branch };
}

export function primeWrappedDashboardProfile(cache: WrappedCache, user: { login: string; name: string | null; avatar_url: string; public_repos: number }, repositories: { id: number; name: string; html_url: string; description: string | null; language: string | null; stargazers_count: number }[]) {
  const profile = publicUser(user);
  const repos = repositories.map((repo) => publicRepository({ ...repo, pushed_at: null, fork: false, archived: false, owner: { login: user.login }, visibility: "public" }));
  return Promise.all([
    cache.set(`profile:${wrappedCacheKey(user.login)}`, profile),
    cache.set(`repositories:${wrappedCacheKey(user.login)}`, { repositories: repos, listMayBeIncomplete: repositories.length >= 100 }),
  ]);
}

export function primeWrappedDashboardLanguages(cache: WrappedCache, username: string, repositories: { nameWithOwner: string; languages: { name: string; bytes: number }[] }[]) {
  return Promise.all(repositories.map((repo) => {
    const name = repo.nameWithOwner.split("/").at(-1) ?? repo.nameWithOwner;
    const languageMap = Object.fromEntries(repo.languages.map((language) => [language.name, language.bytes]));
    return cache.set(`languages:${wrappedCacheKey(username, name)}`, languageMap);
  }));
}

type FetchFunction = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type LoadOptions = { refresh?: boolean; signal?: AbortSignal; onProgress?: (progress: number, message: string) => void };

export function createWrappedDataService(options: { cache?: WrappedCache; fetcher?: FetchFunction; now?: () => number } = {}) {
  const cache = options.cache ?? getWrappedCache();
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now;
  const inFlight = new Map<string, Promise<WrappedLoadResult>>();

  async function readRateLimit() {
    return (await cache.get<RateLimitState>("rate:core"))?.value ?? EMPTY_RATE_LIMIT;
  }

  async function storeRateLimit(rate: RateLimitState) {
    const savedAt = now();
    await cache.set("rate:core", rate, savedAt);
  }

  async function request<T>(url: string, previous: RateLimitState, signal?: AbortSignal): Promise<{ data: T; rate: RateLimitState; response: Response }> {
    let response: Response;
    try {
      response = await fetcher(url, { headers: headers(), signal });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      const rate: RateLimitState = { ...previous, status: "network-error", observedAt: now(), message: "The browser could not reach GitHub. Cached data may still be available." };
      await storeRateLimit(rate);
      throw new WrappedApiError(rate.message, null, false, rate);
    }
    const rate = updateRateLimit(previous, response, now());
    await storeRateLimit(rate);
    if (!response.ok) {
      let detail = rate.message;
      try {
        const body = await response.clone().json() as { message?: string };
        if (body.message && !rate.message.includes("limit")) detail = body.message;
      } catch { /* Rate-limit headers remain authoritative. */ }
      if (response.status === 404) detail = "GitHub profile or public repository was not found.";
      throw new WrappedApiError(detail, response.status, response.status === 403 || response.status === 429, rate);
    }
    return { data: await response.json() as T, rate, response };
  }

  async function cachedResource<T>(key: string, refresh: boolean, mayRequest: boolean, signal: AbortSignal | undefined, fetchValue: (rate: RateLimitState) => Promise<{ value: T; rate: RateLimitState }>, currentRate: RateLimitState): Promise<{ resource: Resource<T>; rate: RateLimitState }> {
    const cached = await cache.get<T>(key);
    const fresh = cached != null && cached.expiresAt > now();
    if (fresh && !refresh) return { resource: { value: cached.value, savedAt: cached.savedAt, stale: false, error: null, blocked: false }, rate: currentRate };
    if (!mayRequest || isBlocked(currentRate, now())) return { resource: { value: cached?.value ?? null, savedAt: cached?.savedAt ?? null, stale: cached != null, error: null, blocked: true }, rate: currentRate };
    try {
      const result = await fetchValue(currentRate);
      const record = await cache.set(key, result.value, now());
      return { resource: { value: result.value, savedAt: record.savedAt, stale: false, error: null, blocked: false }, rate: result.rate };
    } catch (error) {
      if (error instanceof WrappedApiError) {
        return { resource: { value: cached?.value ?? null, savedAt: cached?.savedAt ?? null, stale: cached != null, error, blocked: error.rateLimited }, rate: error.rateLimit };
      }
      if (signal?.aborted) throw error;
      const wrapped = error instanceof Error ? error : new Error("GitHub request failed.");
      return { resource: { value: cached?.value ?? null, savedAt: cached?.savedAt ?? null, stale: cached != null, error: wrapped, blocked: false }, rate: currentRate };
    }
  }

  async function load(rawUsername: string, year: number, loadOptions: LoadOptions = {}): Promise<WrappedLoadResult> {
    const usernameInput = rawUsername.trim();
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(usernameInput)) throw new Error("Enter a valid GitHub username.");
    if (!Number.isInteger(year) || year < 2008 || year > new Date().getFullYear()) throw new Error("Choose a year between 2008 and the current year.");
    const username = usernameInput.toLowerCase();
    const snapshotKey = `snapshot:${wrappedCacheKey(username, year)}`;
    const snapshot = await cache.get<WrappedData>(snapshotKey);
    const cacheAvailable = await cache.availability();
    const rateAtStart = await readRateLimit();
    if (snapshot && snapshot.expiresAt > now() && !loadOptions.refresh) {
      const freshnessAt = snapshot.value.dataFreshnessAt ?? snapshot.savedAt;
      return { data: snapshot.value, cacheStatus: snapshot.value.partial ? "partial" : "fresh", cachedAt: freshnessAt, cacheAgeMs: Math.max(0, now() - freshnessAt), cacheAvailable, rateLimit: rateAtStart, message: snapshot.value.partial ? "Using a cached partial snapshot." : "Using a fresh cached Wrapped snapshot." };
    }
    if (loadOptions.refresh && isBlocked(rateAtStart, now())) {
      if (snapshot) {
        const freshnessAt = snapshot.value.dataFreshnessAt ?? snapshot.savedAt;
        return { data: snapshot.value, cacheStatus: "blocked", cachedAt: freshnessAt, cacheAgeMs: Math.max(0, now() - freshnessAt), cacheAvailable, rateLimit: rateAtStart, message: "Refresh was blocked by GitHub's current rate limit. Showing the cached snapshot." };
      }
      throw new WrappedApiError(rateAtStart.message, rateAtStart.status === "primary-exhausted" ? 403 : 429, true, rateAtStart);
    }
    const flightKey = `${username}:${year}`;
    const ongoing = inFlight.get(flightKey);
    if (ongoing) return ongoing;

    const promise = (async (): Promise<WrappedLoadResult> => {
      let rate = await readRateLimit();
      const refresh = loadOptions.refresh ?? false;
      let blocked = isBlocked(rate, now());
      let staleUsed = false;
      let anyApiSuccess = false;
      const errors: string[] = [];
      const savedTimes: number[] = [];
      const progress = loadOptions.onProgress;
      const get = <T,>(key: string, fetchValue: (lastRate: RateLimitState) => Promise<{ value: T; rate: RateLimitState }>) => cachedResource<T>(key, refresh, !blocked, loadOptions.signal, fetchValue, rate);

      progress?.(0.03, refresh ? "Refreshing the public GitHub profile…" : "Loading the public GitHub profile…");
      const profileResult = await get<GitHubUser>(`profile:${wrappedCacheKey(username)}`, async (lastRate) => {
        const result = await request<GitHubUser>(`${API}/users/${encodeURIComponent(username)}`, lastRate, loadOptions.signal);
        anyApiSuccess = true;
        return { value: publicUser(result.data), rate: result.rate };
      });
      rate = profileResult.rate;
      blocked ||= profileResult.resource.blocked || isBlocked(rate, now());
      if (blocked && snapshot) {
        const freshnessAt = snapshot.value.dataFreshnessAt ?? snapshot.savedAt;
        return { data: snapshot.value, cacheStatus: "blocked", cachedAt: freshnessAt, cacheAgeMs: Math.max(0, now() - freshnessAt), cacheAvailable, rateLimit: rate, message: "GitHub requests stopped at the rate limit. Showing the cached snapshot." };
      }
      if (profileResult.resource.stale) staleUsed = true;
      if (profileResult.resource.savedAt != null) savedTimes.push(profileResult.resource.savedAt);
      if (!profileResult.resource.value) {
        if (profileResult.resource.error) errors.push(profileResult.resource.error.message);
        if (snapshot) {
          const freshnessAt = snapshot.value.dataFreshnessAt ?? snapshot.savedAt;
          return { data: snapshot.value, cacheStatus: "stale", cachedAt: freshnessAt, cacheAgeMs: Math.max(0, now() - freshnessAt), cacheAvailable, rateLimit: rate, message: "GitHub data was unavailable; showing the cached snapshot." };
        }
        throw profileResult.resource.error ?? new WrappedApiError(rate.message, null, blocked, rate);
      }
      const profile = profileResult.resource.value;

      progress?.(0.08, "Loading public repository metadata…");
      const repoResult = await get<RepositoryCache>(`repositories:${wrappedCacheKey(username)}`, async (lastRate) => {
        const result = await request<GitHubRepository[]>(`${API}/users/${encodeURIComponent(profile.login)}/repos?type=owner&visibility=public&sort=pushed&direction=desc&per_page=100&page=1`, lastRate, loadOptions.signal);
        anyApiSuccess = true;
        const owned = result.data.filter((repo) => repo.visibility === "public" && repo.owner?.login?.toLowerCase() === profile.login.toLowerCase() && !repo.fork && !repo.archived).map(publicRepository);
        return { value: { repositories: owned, listMayBeIncomplete: result.data.length >= 100 || parseLinkHasNext(result.response.headers.get("link")) }, rate: result.rate };
      });
      rate = repoResult.rate;
      blocked ||= repoResult.resource.blocked || isBlocked(rate, now());
      if (repoResult.resource.stale) staleUsed = true;
      if (repoResult.resource.savedAt != null) savedTimes.push(repoResult.resource.savedAt);
      if (!repoResult.resource.value) {
        if (repoResult.resource.error) errors.push(repoResult.resource.error.message);
        if (snapshot) {
          const freshnessAt = snapshot.value.dataFreshnessAt ?? snapshot.savedAt;
          return { data: snapshot.value, cacheStatus: "stale", cachedAt: freshnessAt, cacheAgeMs: Math.max(0, now() - freshnessAt), cacheAvailable, rateLimit: rate, message: "Repository data was unavailable; showing the cached snapshot." };
        }
        throw repoResult.resource.error ?? new WrappedApiError(rate.message, null, blocked, rate);
      }
      const repositories = repoResult.resource.value.repositories;
      const repositoryListMayBeIncomplete = repoResult.resource.value.listMayBeIncomplete;
      const selected = repositories.slice(0, WRAPPED_REPOSITORIES_TO_SCAN);
      const languageBytes = new Map<string, number>();
      const dateCounts = new Map<string, number>();
      const observedDates: string[] = [];
      const monthlyCommits = Array.from({ length: 12 }, () => 0);
      const weekdayCommits = Array.from({ length: 7 }, () => 0);
      let languagesScanned = 0;
      let commitsFound = 0;
      let commitRepositoriesScanned = 0;
      let cappedCount = 0;
      let commitFailureCount = 0;
      let missingLanguageCount = 0;

      for (let index = 0; index < selected.length; index += 1) {
        if (loadOptions.signal?.aborted) throw new DOMException("Request cancelled", "AbortError");
        const repository = selected[index];
        progress?.(0.1 + index / Math.max(1, selected.length) * 0.84, `Checking ${repository.name} (${index + 1}/${selected.length})…`);
        const languageKey = `languages:${wrappedCacheKey(username, repository.name)}`;
        const languageResult = await get<Record<string, number>>(languageKey, async (lastRate) => {
          const result = await request<Record<string, number>>(`${API}/repos/${encodeURIComponent(profile.login)}/${encodeURIComponent(repository.name)}/languages`, lastRate, loadOptions.signal);
          anyApiSuccess = true;
          return { value: Object.fromEntries(Object.entries(result.data).filter((entry) => Number.isFinite(entry[1]) && entry[1] >= 0)), rate: result.rate };
        });
        rate = languageResult.rate;
        blocked ||= languageResult.resource.blocked || isBlocked(rate, now());
        if (languageResult.resource.stale) staleUsed = true;
        if (languageResult.resource.savedAt != null) savedTimes.push(languageResult.resource.savedAt);
        if (languageResult.resource.value) {
          languagesScanned += 1;
          for (const [name, bytes] of Object.entries(languageResult.resource.value)) languageBytes.set(name, (languageBytes.get(name) ?? 0) + bytes);
        } else {
          missingLanguageCount += 1;
          if (languageResult.resource.error) errors.push(`${repository.name}: ${languageResult.resource.error.message}`);
        }

        const commitsKey = `commits:${wrappedCacheKey(username, repository.name, year)}`;
        const commitResult = await get<CommitStats>(commitsKey, async (lastRate) => {
          const query = new URLSearchParams({ author: profile.login, since: `${year}-01-01T00:00:00Z`, until: `${year + 1}-01-01T00:00:00Z`, per_page: "100", page: "1" });
          const result = await request<GitHubCommit[]>(`${API}/repos/${encodeURIComponent(profile.login)}/${encodeURIComponent(repository.name)}/commits?${query}`, lastRate, loadOptions.signal);
          anyApiSuccess = true;
          return { value: { commits: result.data.map((item) => ({ login: item.author?.login?.toLowerCase() ?? null, date: item.commit?.author?.date ?? null })), capped: result.data.length === 100 || parseLinkHasNext(result.response.headers.get("link")) }, rate: result.rate };
        });
        rate = commitResult.rate;
        blocked ||= commitResult.resource.blocked || isBlocked(rate, now());
        if (commitResult.resource.stale) staleUsed = true;
        if (commitResult.resource.savedAt != null) savedTimes.push(commitResult.resource.savedAt);
        if (!commitResult.resource.value) {
          commitFailureCount += 1;
          if (commitResult.resource.error) errors.push(`${repository.name}: ${commitResult.resource.error.message}`);
          continue;
        }
        commitRepositoriesScanned += 1;
        if (commitResult.resource.value.capped) cappedCount += 1;
        for (const item of commitResult.resource.value.commits) {
          if (item.login !== profile.login.toLowerCase() || !item.date) continue;
          const timestamp = Date.parse(item.date);
          if (!Number.isFinite(timestamp)) continue;
          const date = new Date(timestamp).toISOString().slice(0, 10);
          if (!date.startsWith(`${year}-`)) continue;
          commitsFound += 1; observedDates.push(date); dateCounts.set(date, (dateCounts.get(date) ?? 0) + 1);
          const parsed = new Date(`${date}T00:00:00Z`);
          monthlyCommits[parsed.getUTCMonth()] += 1;
          weekdayCommits[parsed.getUTCDay()] += 1;
        }
      }

      const totalLanguageBytes = [...languageBytes.values()].reduce((sum, bytes) => sum + bytes, 0);
      const languages = [...languageBytes.entries()].map(([name, bytes]) => ({ name, bytes, percentage: totalLanguageBytes ? bytes / totalLanguageBytes * 100 : 0 })).sort((a, b) => b.bytes - a.bytes);
      const monthIndex = monthlyCommits.reduce((best, value, index, list) => value > list[best] ? index : best, 0);
      const weekdayIndex = weekdayCommits.reduce((best, value, index, list) => value > list[best] ? index : best, 0);
      const notes: string[] = [];
      const repoListMayBeIncomplete = repositoryListMayBeIncomplete;
      if (repositories.length > WRAPPED_REPOSITORIES_TO_SCAN) notes.push(`Only the ${WRAPPED_REPOSITORIES_TO_SCAN} most recently pushed owned public repositories were scanned for activity and language bytes.`);
      if (repoListMayBeIncomplete) notes.push("The public repository list reached its 100-item page limit; repository highlights may be incomplete.");
      if (cappedCount) notes.push(`${cappedCount} repository commit lists reached the 100-commit page limit; activity totals are lower bounds.`);
      if (commitFailureCount) notes.push(`${commitFailureCount} repositories did not return year-specific commit data.`);
      if (missingLanguageCount) notes.push(`Language byte data was missing for ${missingLanguageCount} scanned repositories.`);
      if (blocked) notes.push(rate.message);
      if (staleUsed) notes.push("Some results came from expired browser cache because GitHub data could not be refreshed.");
      if (errors.length && !blocked) notes.push("Some public GitHub requests failed; this Wrapped snapshot is partial.");
      const activityAvailable = selected.length === 0 || commitRepositoriesScanned > 0;
      if (!activityAvailable) notes.push("No year-specific public commit data was available; activity statistics are Unknown.");
      const partial = blocked || repoListMayBeIncomplete || selected.length < repositories.length || cappedCount > 0 || commitFailureCount > 0 || missingLanguageCount > 0 || errors.length > 0 || !activityAvailable;
      const lastSuccessfulFetchAt = rate.lastSuccessfulFetchAt ?? (anyApiSuccess ? now() : snapshot?.value.lastSuccessfulFetchAt ?? null);
      const data: WrappedData = {
        username: profile.login, name: profile.name, avatarUrl: profile.avatar_url, year, publicRepositoryCount: profile.public_repos,
        repositories: [...repositories].sort((a, b) => b.stargazers_count - a.stargazers_count).slice(0, 5),
        repositoriesScanned: selected.length, repoListMayBeIncomplete, commitsFound, activityAvailable, commitRepositoriesScanned,
        days: Array.from({ length: new Date(Date.UTC(year + 1, 0, 0)).getUTCDate() === 366 ? 366 : 365 }, (_, index) => {
          const date = new Date(Date.UTC(year, 0, 1 + index)).toISOString().slice(0, 10);
          return { date, count: dateCounts.get(date) ?? 0 };
        }),
        languages: languages.slice(0, 12), languageRepositoriesScanned: languagesScanned, monthlyCommits, weekdayCommits,
        longestObservedStreak: longestStreak(observedDates),
        mostActiveMonth: commitsFound ? { label: MONTHS[monthIndex], commits: monthlyCommits[monthIndex] } : null,
        mostActiveWeekday: commitsFound ? { label: WEEKDAYS[weekdayIndex], commits: weekdayCommits[weekdayIndex] } : null,
        notes: [...new Set(notes)], partial, lastSuccessfulFetchAt,
        dataFreshnessAt: savedTimes.length ? Math.min(...savedTimes) : snapshot?.value.dataFreshnessAt ?? null,
      };
      const savedSnapshot = await cache.set(snapshotKey, data, now());
      const cacheStatus: WrappedCacheStatus = blocked ? "blocked" : staleUsed ? "stale" : partial ? "partial" : anyApiSuccess ? "collected" : "fresh";
      progress?.(1, partial ? "Wrapped data is ready with partial coverage." : "Wrapped data is ready.");
      const freshnessAt = data.dataFreshnessAt ?? savedSnapshot.savedAt;
      return { data, cacheStatus, cachedAt: freshnessAt, cacheAgeMs: Math.max(0, now() - freshnessAt), cacheAvailable: await cache.availability(), rateLimit: rate, message: blocked ? "GitHub requests stopped at the rate limit. Cached results were reused where available." : staleUsed ? "Fresh and stale cached data were combined." : anyApiSuccess ? "GitHub data collected and cached." : "Using cached GitHub data." };
    })();
    inFlight.set(flightKey, promise);
    try { return await promise; }
    finally { inFlight.delete(flightKey); }
  }

  return { load, readRateLimit, clear: () => cache.clear(), cache };
}

const defaultService = createWrappedDataService();
export const loadWrappedData = defaultService.load;
export const readWrappedRateLimit = defaultService.readRateLimit;
export const clearWrappedCache = defaultService.clear;
export const getWrappedCacheAvailability = () => defaultService.cache.availability();
