import "server-only";

import { TOP_REPO_COUNT } from "@/lib/constants";
import type {
  GitHubProfilePayload,
  GitHubRepo,
  GitHubUser,
} from "@/lib/types/github";

const USER_AGENT = "GitHubUsersearch/1.0 (Next.js; +https://github.com)";

const MAX_REPO_PAGES = 20;

export function githubApiHeaders(): HeadersInit {
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": USER_AGENT,
  };
  if (process.env.GITHUB_TOKEN) {
    h.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return h;
}

export function parseGitHubRateLimit(res: Response) {
  const remaining = res.headers.get("x-ratelimit-remaining");
  const limit = res.headers.get("x-ratelimit-limit");
  const reset = res.headers.get("x-ratelimit-reset");
  return {
    remaining: remaining != null ? Number(remaining) : null,
    limit: limit != null ? Number(limit) : null,
    reset: reset != null ? Number(reset) * 1000 : null,
  };
}

type GitHubRepoResponse = GitHubRepo & {
  owner?: { login?: string };
  visibility?: string;
};

function toPublicUser(value: Record<string, unknown>): GitHubUser {
  return {
    login: String(value.login ?? ""),
    id: Number(value.id ?? 0),
    avatar_url: String(value.avatar_url ?? ""),
    html_url: String(value.html_url ?? ""),
    name: typeof value.name === "string" ? value.name : null,
    bio: typeof value.bio === "string" ? value.bio : null,
    company: typeof value.company === "string" ? value.company : null,
    location: typeof value.location === "string" ? value.location : null,
    blog: typeof value.blog === "string" ? value.blog : null,
    public_repos: Number(value.public_repos ?? 0),
    followers: Number(value.followers ?? 0),
    following: Number(value.following ?? 0),
    created_at: String(value.created_at ?? ""),
  };
}

function toPublicOwnedRepository(
  repository: GitHubRepoResponse,
  login: string,
): GitHubRepo | null {
  if (
    repository.visibility?.toUpperCase() !== "PUBLIC" ||
    repository.owner?.login?.toLowerCase() !== login.toLowerCase() ||
    repository.fork
  ) {
    return null;
  }

  return {
    id: repository.id,
    name: repository.name,
    full_name: repository.full_name,
    html_url: repository.html_url,
    description: repository.description,
    stargazers_count: repository.stargazers_count,
    language: repository.language,
    fork: repository.fork,
    archived: repository.archived,
  };
}

async function fetchAllUserRepos(
  login: string,
): Promise<{
  repos: GitHubRepo[];
  rate: ReturnType<typeof parseGitHubRateLimit>;
}> {
  const collected: GitHubRepo[] = [];
  let lastRate = {
    remaining: null as number | null,
    limit: null as number | null,
    reset: null as number | null,
  };

  for (let page = 1; page <= MAX_REPO_PAGES; page++) {
    const res = await fetch(
      `https://api.github.com/users/${encodeURIComponent(login)}/repos?per_page=100&page=${page}&type=owner&visibility=public&sort=updated&direction=desc`,
      { headers: githubApiHeaders(), next: { revalidate: 60 } },
    );
    lastRate = parseGitHubRateLimit(res);
    if (!res.ok) break;
    const chunk = (await res.json()) as GitHubRepoResponse[];
    if (!chunk.length) break;
    collected.push(
      ...chunk.flatMap((repository) => {
        const safeRepository = toPublicOwnedRepository(repository, login);
        return safeRepository ? [safeRepository] : [];
      }),
    );
    if (chunk.length < 100) break;
  }

  return { repos: collected, rate: lastRate };
}

export async function fetchGitHubProfile(
  username: string,
): Promise<
  | { ok: true; data: GitHubProfilePayload }
  | {
      ok: false;
      status: number;
      message: string;
      rateLimit: GitHubProfilePayload["rateLimit"];
    }
> {
  const trimmed = username.trim();
  if (!trimmed) {
    return {
      ok: false,
      status: 400,
      message: "Username is required",
      rateLimit: { remaining: null, limit: null, reset: null },
    };
  }

  const userRes = await fetch(
    `https://api.github.com/users/${encodeURIComponent(trimmed)}`,
    {
      headers: githubApiHeaders(),
      next: { revalidate: 60 },
    },
  );
  const rateLimit = parseGitHubRateLimit(userRes);

  if (userRes.status === 404) {
    return { ok: false, status: 404, message: "User not found", rateLimit };
  }
  if (userRes.status === 403) {
    return {
      ok: false,
      status: 403,
      message:
        rateLimit.remaining === 0
          ? "GitHub API rate limit exceeded. Try again later or add GITHUB_TOKEN."
          : "Access denied by GitHub API.",
      rateLimit,
    };
  }
  if (!userRes.ok) {
    const text = await userRes.text();
    return {
      ok: false,
      status: userRes.status,
      message: text.slice(0, 200) || "GitHub request failed",
      rateLimit,
    };
  }

  const user = toPublicUser((await userRes.json()) as Record<string, unknown>);

  const { repos: rawList, rate: reposRate } = await fetchAllUserRepos(trimmed);

  const sorted = rawList
    .filter((r) => !r.fork && !r.archived)
    .sort(
      (a, b) =>
        b.stargazers_count - a.stargazers_count || a.name.localeCompare(b.name),
    );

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
