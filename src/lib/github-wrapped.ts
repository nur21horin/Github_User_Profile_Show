export type WrappedRepository = {
  id: number;
  name: string;
  html_url: string;
  description: string | null;
  language: string | null;
  stargazers_count: number;
  pushed_at: string | null;
  default_branch: string;
};

export type WrappedDay = { date: string; count: number };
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
  days: WrappedDay[];
  languages: { name: string; bytes: number; percentage: number }[];
  languageRepositoriesScanned: number;
  monthlyCommits: number[];
  weekdayCommits: number[];
  longestObservedStreak: number;
  mostActiveMonth: { label: string; commits: number } | null;
  mostActiveWeekday: { label: string; commits: number } | null;
  notes: string[];
  rateLimitRemaining: number | null;
};

type GitHubUser = { login: string; name: string | null; avatar_url: string; public_repos: number };
type GitHubRepository = WrappedRepository & { fork: boolean; archived: boolean; owner?: { login?: string }; visibility?: string };
type GitHubCommit = { author?: { login?: string } | null; commit?: { author?: { date?: string | null } | null } };

const API = "https://api.github.com";
const REPOSITORIES_TO_SCAN = 20;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function headers(): HeadersInit {
  return { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
}

async function request<T>(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { headers: headers(), signal });
  if (!response.ok) {
    const detail = response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0"
      ? "GitHub's unauthenticated API rate limit is exhausted. Try again later."
      : response.status === 404 ? "GitHub profile or public repository was not found."
        : `GitHub returned HTTP ${response.status}.`;
    throw new Error(detail);
  }
  return { data: await response.json() as T, response };
}

function parseLinkHasNext(link: string | null) {
  return link?.split(",").some((part) => /rel="next"/.test(part)) ?? false;
}

function longestStreak(dates: string[]) {
  let longest = 0;
  let running = 0;
  let previous = "";
  for (const date of [...new Set(dates)].sort()) {
    const day = new Date(`${date}T00:00:00Z`);
    const prior = previous ? new Date(`${previous}T00:00:00Z`) : null;
    running = prior && day.getTime() - prior.getTime() === 86_400_000 ? running + 1 : 1;
    longest = Math.max(longest, running);
    previous = date;
  }
  return longest;
}

export async function fetchWrappedData(
  rawUsername: string,
  year: number,
  onProgress?: (progress: number, message: string) => void,
  signal?: AbortSignal,
): Promise<WrappedData> {
  const username = rawUsername.trim();
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(username)) throw new Error("Enter a valid GitHub username.");
  if (!Number.isInteger(year) || year < 2008 || year > new Date().getFullYear()) throw new Error("Choose a year between 2008 and the current year.");
  onProgress?.(0.04, "Loading the public GitHub profile…");
  const profileResult = await request<GitHubUser>(`${API}/users/${encodeURIComponent(username)}`, signal);
  const profile = profileResult.data;
  const reposResult = await request<GitHubRepository[]>(`${API}/users/${encodeURIComponent(profile.login)}/repos?type=owner&visibility=public&sort=pushed&direction=desc&per_page=100&page=1`, signal);
  const allOwned = reposResult.data.filter((repo) => repo.visibility === "public" && repo.owner?.login?.toLowerCase() === profile.login.toLowerCase() && !repo.fork && !repo.archived);
  const repos = allOwned.slice(0, REPOSITORIES_TO_SCAN);
  const since = `${year}-01-01T00:00:00Z`;
  const until = `${year + 1}-01-01T00:00:00Z`;
  const dateCounts = new Map<string, number>();
  const monthlyCommits = Array.from({ length: 12 }, () => 0);
  const weekdayCommits = Array.from({ length: 7 }, () => 0);
  const languageBytes = new Map<string, number>();
  const notes: string[] = [];
  let languageRepositoriesScanned = 0;
  const parseRemaining = (response: Response) => {
    const value = response.headers.get("x-ratelimit-remaining");
    return value == null ? null : Number(value);
  };
  let rateLimitRemaining = parseRemaining(profileResult.response);
  let completedRepos = 0;
  const scanResults: { languagePairs: [string, number][]; commits: { login: string | null; date: string | null }[]; languageOk: boolean; commitOk: boolean; capped: boolean }[] = [];
  let rateExhausted = false;

  // Keep browser requests bounded and serialize each pair to reduce pressure on GitHub's anonymous rate limit.
  for (let index = 0; index < repos.length; index += 1) {
    if (signal?.aborted) throw new DOMException("Request cancelled", "AbortError");
    if (rateExhausted || rateLimitRemaining === 0) {
      rateExhausted = true;
      notes.push("GitHub's anonymous rate limit stopped the scan early; remaining repositories were left Unknown.");
      break;
    }
    const repo = repos[index];
    onProgress?.(0.1 + (index / Math.max(1, repos.length)) * 0.8, `Scanning ${repo.name} (${index + 1}/${repos.length})…`);
    const base = `${API}/repos/${encodeURIComponent(profile.login)}/${encodeURIComponent(repo.name)}`;
    let languagePairs: [string, number][] = [];
    let languageOk = false;
    let commits: { login: string | null; date: string | null }[] = [];
    let commitOk = false;
    let capped = false;
    try {
      const languageResult = await request<Record<string, number>>(`${base}/languages`, signal);
      languagePairs = Object.entries(languageResult.data).filter((entry) => Number.isFinite(entry[1]) && entry[1] >= 0);
      languageOk = true;
      rateLimitRemaining = parseRemaining(languageResult.response);
    } catch (error) {
      // Empty repositories and repositories without readable language data remain absent from language percentages.
      if (error instanceof Error && error.message.includes("rate limit")) rateExhausted = true;
    }
    if (rateExhausted) {
      notes.push("GitHub's anonymous rate limit stopped the scan early; remaining repositories were left Unknown.");
      break;
    }
    try {
      const query = new URLSearchParams({ author: profile.login, since, until, per_page: "100", page: "1" });
      const commitResult = await request<GitHubCommit[]>(`${base}/commits?${query}`, signal);
      commits = commitResult.data.map((item) => ({ login: item.author?.login?.toLowerCase() ?? null, date: item.commit?.author?.date ?? null }));
      commitOk = true;
      capped = commits.length === 100 || parseLinkHasNext(commitResult.response.headers.get("link"));
      rateLimitRemaining = parseRemaining(commitResult.response);
    } catch (error) {
      if (error instanceof Error && error.message.includes("rate limit")) notes.push("GitHub rate limiting stopped part of the repository commit scan.");
      if (error instanceof Error && error.message.includes("rate limit")) rateExhausted = true;
    }
    scanResults.push({ languagePairs, commits, languageOk, commitOk, capped });
    completedRepos += 1;
    if (rateExhausted) {
      notes.push("GitHub's anonymous rate limit stopped the scan early; remaining repositories were left Unknown.");
      break;
    }
  }

  let commitsFound = 0;
  const observedDates: string[] = [];
  let cappedCommitRepositories = 0;
  let failedCommitRepositories = 0;
  for (const result of scanResults) {
    if (result.languageOk) {
      languageRepositoriesScanned += 1;
      for (const [name, bytes] of result.languagePairs) languageBytes.set(name, (languageBytes.get(name) ?? 0) + bytes);
    }
    if (!result.commitOk) { failedCommitRepositories += 1; continue; }
    if (result.capped) cappedCommitRepositories += 1;
    for (const item of result.commits) {
      if (item.login !== profile.login.toLowerCase() || !item.date) continue;
      const timestamp = Date.parse(item.date);
      if (!Number.isFinite(timestamp)) continue;
      const date = new Date(timestamp).toISOString().slice(0, 10);
      if (!date.startsWith(`${year}-`)) continue;
      commitsFound += 1;
      observedDates.push(date);
      dateCounts.set(date, (dateCounts.get(date) ?? 0) + 1);
      const parsed = new Date(`${date}T00:00:00Z`);
      monthlyCommits[parsed.getUTCMonth()] += 1;
      weekdayCommits[parsed.getUTCDay()] += 1;
    }
  }
  if (allOwned.length > REPOSITORIES_TO_SCAN) notes.push(`Only the ${REPOSITORIES_TO_SCAN} most recently pushed owned public repositories were scanned for activity and language bytes.`);
  if (parseLinkHasNext(reposResult.response.headers.get("link"))) notes.push("GitHub has additional repository pages; the initial page of 100 repositories was used for repository highlights.");
  if (cappedCommitRepositories) notes.push(`${cappedCommitRepositories} repository commit lists reached the 100-commit page limit; activity totals are lower bounds.`);
  if (failedCommitRepositories) notes.push(`${failedCommitRepositories} repositories did not return commit data; activity totals are incomplete.`);
  if (!repos.length) notes.push("No owned, non-fork public repositories were available to scan.");
  if (languageRepositoriesScanned < repos.length) notes.push(`Language byte data was returned for ${languageRepositoriesScanned} of ${repos.length} scanned repositories.`);
  const totalLanguageBytes = [...languageBytes.values()].reduce((sum, value) => sum + value, 0);
  const languages = [...languageBytes.entries()].map(([name, bytes]) => ({ name, bytes, percentage: totalLanguageBytes ? bytes / totalLanguageBytes * 100 : 0 })).sort((a, b) => b.bytes - a.bytes);
  const monthIndex = monthlyCommits.reduce((best, value, index, list) => value > list[best] ? index : best, 0);
  const weekdayIndex = weekdayCommits.reduce((best, value, index, list) => value > list[best] ? index : best, 0);
  onProgress?.(1, "Wrapped data is ready.");
  return {
    username: profile.login,
    name: profile.name,
    avatarUrl: profile.avatar_url,
    year,
    publicRepositoryCount: profile.public_repos,
    repositories: [...allOwned].sort((a, b) => b.stargazers_count - a.stargazers_count).slice(0, 5),
    repositoriesScanned: completedRepos,
    repoListMayBeIncomplete: parseLinkHasNext(reposResult.response.headers.get("link")),
    commitsFound,
    days: Array.from({ length: new Date(Date.UTC(year + 1, 0, 0)).getUTCDate() === 366 ? 366 : 365 }, (_, index) => {
      const date = new Date(Date.UTC(year, 0, 1 + index)).toISOString().slice(0, 10);
      return { date, count: dateCounts.get(date) ?? 0 };
    }),
    languages: languages.slice(0, 12),
    languageRepositoriesScanned,
    monthlyCommits,
    weekdayCommits,
    longestObservedStreak: longestStreak(observedDates),
    mostActiveMonth: commitsFound ? { label: MONTHS[monthIndex], commits: monthlyCommits[monthIndex] } : null,
    mostActiveWeekday: commitsFound ? { label: WEEKDAYS[weekdayIndex], commits: weekdayCommits[weekdayIndex] } : null,
    notes: [...new Set(notes)],
    rateLimitRemaining: Number.isFinite(rateLimitRemaining) ? rateLimitRemaining : null,
  };
}
