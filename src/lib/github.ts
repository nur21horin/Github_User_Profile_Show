import { TOP_REPO_COUNT } from "@/lib/constants";
import type { GitHubProfilePayload, GitHubRepo, GitHubUser } from "@/lib/types/github";

const USER_AGENT = "GitHubUsersearch/1.0 (Next.js; +https://github.com)";

const MAX_REPO_PAGES = 20;

function headers(): HeadersInit {
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": USER_AGENT,
  };
  if (process.env.GITHUB_TOKEN) {
    h.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return h;
}

function parseRateLimit(res: Response) {
  const remaining = res.headers.get("x-ratelimit-remaining");
  const limit = res.headers.get("x-ratelimit-limit");
  const reset = res.headers.get("x-ratelimit-reset");
  return {
    remaining: remaining != null ? Number(remaining) : null,
    limit: limit != null ? Number(limit) : null,
    reset: reset != null ? Number(reset) * 1000 : null,
  };
}

async function fetchAllUserRepos(login: string): Promise<{ repos: GitHubRepo[]; rate: ReturnType<typeof parseRateLimit> }> {
  const collected: GitHubRepo[] = [];
  let lastRate = { remaining: null as number | null, limit: null as number | null, reset: null as number | null };

  for (let page = 1; page <= MAX_REPO_PAGES; page++) {
    const res = await fetch(
      `https://api.github.com/users/${encodeURIComponent(login)}/repos?per_page=100&page=${page}&sort=updated&direction=desc`,
      { headers: headers(), next: { revalidate: 60 } }
    );
    lastRate = parseRateLimit(res);
    if (!res.ok) break;
    const chunk = (await res.json()) as GitHubRepo[];
    if (!chunk.length) break;
    collected.push(...chunk);
    if (chunk.length < 100) break;
  }

  return { repos: collected, rate: lastRate };
}

export async function fetchGitHubProfile(
  username: string
): Promise<{ ok: true; data: GitHubProfilePayload } | { ok: false; status: number; message: string; rateLimit: GitHubProfilePayload["rateLimit"] }> {
  const trimmed = username.trim();
  if (!trimmed) {
    return { ok: false, status: 400, message: "Username is required", rateLimit: { remaining: null, limit: null, reset: null } };
  }

  const userRes = await fetch(`https://api.github.com/users/${encodeURIComponent(trimmed)}`, {
    headers: headers(),
    next: { revalidate: 60 },
  });
  const rateLimit = parseRateLimit(userRes);

  if (userRes.status === 404) {
    return { ok: false, status: 404, message: "User not found", rateLimit };
  }
  if (userRes.status === 403) {
    return {
      ok: false,
      status: 403,
      message: rateLimit.remaining === 0 ? "GitHub API rate limit exceeded. Try again later or add GITHUB_TOKEN." : "Access denied by GitHub API.",
      rateLimit,
    };
  }
  if (!userRes.ok) {
    const text = await userRes.text();
    return { ok: false, status: userRes.status, message: text.slice(0, 200) || "GitHub request failed", rateLimit };
  }

  const user = (await userRes.json()) as GitHubUser;

  const { repos: rawList, rate: reposRate } = await fetchAllUserRepos(trimmed);

  const sorted = rawList
    .filter((r) => !r.fork && !r.archived)
    .sort((a, b) => b.stargazers_count - a.stargazers_count || a.name.localeCompare(b.name));

  const allRepos = sorted;
  const topRepos = sorted.slice(0, TOP_REPO_COUNT);

  const mergedRemaining =
    rateLimit.remaining != null && reposRate.remaining != null
      ? Math.min(rateLimit.remaining, reposRate.remaining)
      : (rateLimit.remaining ?? reposRate.remaining);

  return {
    ok: true,
    data: {
      user,
      repos: topRepos,
      allRepos,
      rateLimit: {
        remaining: mergedRemaining,
        limit: rateLimit.limit ?? reposRate.limit,
        reset: rateLimit.reset ?? reposRate.reset,
      },
    },
  };
}
