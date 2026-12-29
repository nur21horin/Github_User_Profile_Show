import "server-only";

import { unstable_cache } from "next/cache";
import type {
  LanguageIntelligenceData,
  RepositoryLanguageAnalysis,
  RepositoryLanguageEntry,
  UnanalyzedRepository,
} from "@/lib/types/language-intelligence";
import type {
  RepositoryHealthRecord,
  RepositoryHealthSummary,
} from "@/lib/types/repository-health";
import {
  analyzeRepositoryHealth,
  summarizeRepositoryHealth,
} from "@/lib/repository-health";

const GRAPHQL_ENDPOINT = "https://api.github.com/graphql";
const REPOSITORY_PAGE_SIZE = 20;
const MAX_REPOSITORY_PAGES = 100;
const MAX_LANGUAGES_PER_REPOSITORY = 100;
const USER_AGENT = "GitHubUsersearch/1.0 (Next.js; +https://github.com)";
type LanguageNode = { name?: string | null };
type LanguageEdge = { size?: number | null; node?: LanguageNode | null };
type TreeEntry = { name?: string | null; type?: string | null };
type TreeNode = { entries?: (TreeEntry | null)[] | null };
type RepositoryNode = {
  id?: string | null;
  nameWithOwner?: string | null;
  url?: string | null;
  isFork?: boolean | null;
  isArchived?: boolean | null;
  isEmpty?: boolean | null;
  visibility?: string | null;
  owner?: { login?: string | null } | null;
  description?: string | null;
  licenseInfo?: { spdxId?: string | null; name?: string | null } | null;
  pushedAt?: string | null;
  rootTree?: TreeNode | null;
  githubTree?: TreeNode | null;
  docsTree?: TreeNode | null;
  languages?: {
    totalSize?: number | null;
    edges?: (LanguageEdge | null)[] | null;
    pageInfo?: { hasNextPage?: boolean | null } | null;
  } | null;
};

type GraphQLPage = {
  data?: {
    rateLimit?: { remaining?: number; limit?: number; resetAt?: string };
    user?: {
      login?: string;
      repositories?: {
        totalCount?: number;
        nodes?: (RepositoryNode | null)[] | null;
        pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
      } | null;
    } | null;
  };
  errors?: { message: string; type?: string }[];
};

export class GitHubLanguageIntelligenceError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "GitHubLanguageIntelligenceError";
  }
}

function isValidGitHubLogin(login: string) {
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(login);
}

function buildRepositoryQuery() {
  return `query PublicLanguageIntelligence($login: String!, $cursor: String) {
    rateLimit { remaining limit resetAt }
    user(login: $login) {
      login
      repositories(
        first: ${REPOSITORY_PAGE_SIZE}
        after: $cursor
        ownerAffiliations: [OWNER]
        privacy: PUBLIC
        isFork: false
        orderBy: { field: UPDATED_AT, direction: DESC }
      ) {
        totalCount
        nodes {
          id
          nameWithOwner
          url
          isFork
          isArchived
          isEmpty
          visibility
          owner { login }
          description
          licenseInfo { spdxId name }
          pushedAt
          rootTree: object(expression: "HEAD:") {
            ... on Tree { entries { name type } }
          }
          githubTree: object(expression: "HEAD:.github") {
            ... on Tree { entries { name } }
          }
          docsTree: object(expression: "HEAD:docs") {
            ... on Tree { entries { name } }
          }
          languages(first: ${MAX_LANGUAGES_PER_REPOSITORY}, orderBy: { field: SIZE, direction: DESC }) {
            totalSize
            edges { size node { name } }
            pageInfo { hasNextPage }
          }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }`;
}

function recordRateLimit(
  page: GraphQLPage,
  current: {
    remaining: number | null;
    limit: number | null;
    reset: number | null;
  },
) {
  const rateLimit = page.data?.rateLimit;
  return {
    remaining: rateLimit?.remaining ?? current.remaining,
    limit: rateLimit?.limit ?? current.limit,
    reset: rateLimit?.resetAt ? Date.parse(rateLimit.resetAt) : current.reset,
  };
}

function languageEntries(
  edges: (LanguageEdge | null)[],
): RepositoryLanguageEntry[] | null {
  const entries: RepositoryLanguageEntry[] = [];
  for (const edge of edges) {
    const name = edge?.node?.name;
    const bytes = edge?.size;
    if (!name || typeof bytes !== "number" || bytes < 0) return null;
    entries.push({ name, bytes, percentage: 0 });
  }
  return entries;
}

function makePublicRepositoryAnalysis(
  repository: RepositoryNode,
  login: string,
): RepositoryLanguageAnalysis | null {
  if (
    repository.visibility !== "PUBLIC" ||
    repository.isFork !== false ||
    repository.owner?.login?.toLowerCase() !== login.toLowerCase() ||
    !repository.nameWithOwner ||
    !repository.url
  ) {
    return null;
  }

  return {
    nameWithOwner: repository.nameWithOwner,
    url: repository.url,
    totalLanguageBytes: repository.languages?.totalSize ?? 0,
    languages: [],
  };
}

async function fetchPublicLanguageIntelligence(
  login: string,
): Promise<LanguageIntelligenceData> {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    throw new GitHubLanguageIntelligenceError(
      "Language intelligence requires GITHUB_TOKEN configured on the server.",
      503,
    );
  }

  const query = buildRepositoryQuery();
  const repositories = new Map<string, RepositoryLanguageAnalysis>();
  const repositoriesNotAnalyzed: UnanalyzedRepository[] = [];
  const repositoryHealthRecords = new Map<string, RepositoryHealthRecord>();
  const coverageNotes = new Set<string>();
  const languageBytes = new Map<string, number>();
  const evaluatedAt = new Date();
  let totalEligibleRepositories: number | null = null;
  let cursor: string | null = null;
  let pagesFetched = 0;
  let paginationComplete = false;
  let partialGraphQLErrors = false;
  let rateLimit = {
    remaining: null as number | null,
    limit: null as number | null,
    reset: null as number | null,
  };

  while (pagesFetched < MAX_REPOSITORY_PAGES) {
    let response: Response;
    try {
      response = await fetch(GRAPHQL_ENDPOINT, {
        method: "POST",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "User-Agent": USER_AGENT,
        },
        body: JSON.stringify({ query, variables: { login, cursor } }),
        cache: "no-store",
      });
    } catch {
      if (pagesFetched === 0) {
        throw new GitHubLanguageIntelligenceError(
          "Unable to reach GitHub GraphQL.",
          502,
        );
      }
      coverageNotes.add(
        "GitHub could not return every repository page; remaining repositories are uncounted.",
      );
      break;
    }

    if (response.status === 401) {
      throw new GitHubLanguageIntelligenceError(
        "GitHub rejected GITHUB_TOKEN. Check that it is valid.",
        401,
      );
    }
    if (response.status === 403) {
      throw new GitHubLanguageIntelligenceError(
        "GitHub denied the request or its GraphQL rate limit was reached.",
        403,
      );
    }
    if (!response.ok) {
      if (pagesFetched === 0) {
        throw new GitHubLanguageIntelligenceError(
          `GitHub GraphQL request failed (${response.status}).`,
          502,
        );
      }
      coverageNotes.add(
        "GitHub could not return every repository page; remaining repositories are uncounted.",
      );
      break;
    }

    let page: GraphQLPage;
    try {
      page = (await response.json()) as GraphQLPage;
    } catch {
      if (pagesFetched === 0) {
        throw new GitHubLanguageIntelligenceError(
          "GitHub returned an invalid GraphQL response.",
          502,
        );
      }
      coverageNotes.add(
        "GitHub returned an invalid response for a later repository page.",
      );
      break;
    }
    rateLimit = recordRateLimit(page, rateLimit);
    pagesFetched += 1;

    if (page.errors?.length) {
      partialGraphQLErrors = true;
      coverageNotes.add(
        "GitHub returned partial GraphQL errors; some repository language checks may be unavailable.",
      );
      if (!page.data?.user && pagesFetched === 1) {
        const message = page.errors.map((error) => error.message).join("; ");
        if (/could not resolve to a user|user not found/i.test(message)) {
          throw new GitHubLanguageIntelligenceError(
            "GitHub user not found.",
            404,
          );
        }
        if (
          page.errors.some(
            (error) =>
              error.type === "RATE_LIMITED" ||
              /rate limit/i.test(error.message),
          )
        ) {
          throw new GitHubLanguageIntelligenceError(
            "GitHub GraphQL rate limit exceeded. Try again after it resets.",
            403,
          );
        }
        throw new GitHubLanguageIntelligenceError(
          "GitHub could not retrieve public repository language data.",
          502,
        );
      }
    }

    const user = page.data?.user;
    if (user === null && pagesFetched === 1) {
      throw new GitHubLanguageIntelligenceError("GitHub user not found.", 404);
    }
    const connection = user?.repositories;
    if (!connection) {
      coverageNotes.add(
        "A repository page was missing from GitHub's response.",
      );
      break;
    }

    totalEligibleRepositories ??= connection.totalCount ?? null;
    for (const repository of connection.nodes ?? []) {
      if (!repository) {
        coverageNotes.add(
          "GitHub returned an unnamed repository entry that could not be analyzed.",
        );
        continue;
      }
      const safeRepository = makePublicRepositoryAnalysis(repository, login);
      if (!safeRepository) {
        coverageNotes.add(
          "A repository failed the public, owner, or non-fork safety check and was excluded.",
        );
        continue;
      }
      if (repositories.has(safeRepository.nameWithOwner)) continue;

      repositoryHealthRecords.set(
        safeRepository.nameWithOwner,
        analyzeRepositoryHealth({
          nameWithOwner: safeRepository.nameWithOwner,
          url: safeRepository.url,
          archived: repository.isArchived,
          empty: repository.isEmpty,
          description: repository.description,
          license: repository.licenseInfo,
          pushedAt: repository.pushedAt,
          rootEntries: repository.rootTree?.entries,
          githubEntries: repository.githubTree?.entries,
          docsEntries: repository.docsTree?.entries,
          queryIncomplete: Boolean(page.errors?.length),
        }, evaluatedAt),
      );

      const languageConnection = repository.languages;
      const entries = languageConnection?.edges
        ? languageEntries(languageConnection.edges)
        : null;
      if (languageConnection?.pageInfo?.hasNextPage) {
        repositoriesNotAnalyzed.push({
          nameWithOwner: safeRepository.nameWithOwner,
          reason: `Language data exceeds GitHub's ${MAX_LANGUAGES_PER_REPOSITORY}-language page limit.`,
        });
        continue;
      }
      if (languageConnection?.totalSize == null || entries === null) {
        repositoriesNotAnalyzed.push({
          nameWithOwner: safeRepository.nameWithOwner,
          reason: "GitHub did not return a complete language breakdown.",
        });
        continue;
      }

      const repositoryBytes = entries.reduce(
        (total, entry) => total + entry.bytes,
        0,
      );
      if (repositoryBytes !== languageConnection.totalSize) {
        repositoriesNotAnalyzed.push({
          nameWithOwner: safeRepository.nameWithOwner,
          reason:
            "The returned language byte total did not match GitHub's repository total.",
        });
        continue;
      }

      const analyzedRepository = {
        ...safeRepository,
        totalLanguageBytes: languageConnection.totalSize,
        languages: entries,
      };
      repositories.set(analyzedRepository.nameWithOwner, analyzedRepository);
      for (const entry of entries)
        languageBytes.set(
          entry.name,
          (languageBytes.get(entry.name) ?? 0) + entry.bytes,
        );
    }

    const pageInfo = connection.pageInfo;
    if (!pageInfo?.hasNextPage) {
      paginationComplete = true;
      break;
    }
    if (!pageInfo.endCursor || pageInfo.endCursor === cursor) {
      coverageNotes.add(
        "GitHub pagination stopped before the final repository page.",
      );
      break;
    }
    cursor = pageInfo.endCursor;
  }

  if (pagesFetched >= MAX_REPOSITORY_PAGES && !paginationComplete) {
    coverageNotes.add(
      `Analysis stopped at the ${MAX_REPOSITORY_PAGES}-page safety limit.`,
    );
  }
  if (repositoriesNotAnalyzed.length) {
    coverageNotes.add(
      `${repositoriesNotAnalyzed.length} eligible repositories could not be fully analyzed; see the repository list.`,
    );
  }
  if (partialGraphQLErrors)
    coverageNotes.add(
      "Repository counts and language percentages may be incomplete.",
    );

  const successfullyAnalyzedRepositories = repositories.size;
  const unresolvedRepositoryCount =
    totalEligibleRepositories === null
      ? null
      : Math.max(
          0,
          totalEligibleRepositories -
            successfullyAnalyzedRepositories -
            repositoriesNotAnalyzed.length,
        );
  if (unresolvedRepositoryCount && unresolvedRepositoryCount > 0) {
    coverageNotes.add(
      `${unresolvedRepositoryCount} eligible repositories were not returned in analyzed pages.`,
    );
  }
  const totalRepositoriesNotAnalyzed =
    unresolvedRepositoryCount === null
      ? null
      : repositoriesNotAnalyzed.length + unresolvedRepositoryCount;
  const totalLanguageBytes = [...languageBytes.values()].reduce(
    (total, bytes) => total + bytes,
    0,
  );
  const languages = [...languageBytes.entries()]
    .map(([name, bytes]) => ({
      name,
      bytes,
      percentage: totalLanguageBytes ? (bytes / totalLanguageBytes) * 100 : 0,
    }))
    .sort(
      (left, right) =>
        right.bytes - left.bytes || left.name.localeCompare(right.name),
    );
  const analyzedRepositoryList = [...repositories.values()]
    .map((repository) => ({
      ...repository,
      languages: repository.languages.map((language) => ({
        ...language,
        percentage: repository.totalLanguageBytes
          ? (language.bytes / repository.totalLanguageBytes) * 100
          : 0,
      })),
    }))
    .sort((left, right) =>
      left.nameWithOwner.localeCompare(right.nameWithOwner),
    );
  const repositoryHealth: RepositoryHealthSummary = summarizeRepositoryHealth(
    [...repositoryHealthRecords.values()],
    totalEligibleRepositories,
    paginationComplete,
    partialGraphQLErrors,
  );

  return {
    login,
    totalEligibleRepositories,
    successfullyAnalyzedRepositories,
    repositoriesNotAnalyzed,
    unresolvedRepositoryCount,
    totalRepositoriesNotAnalyzed,
    totalLanguageBytes,
    languages,
    repositories: analyzedRepositoryList,
    repositoryHealth,
    coverageComplete:
      paginationComplete &&
      !partialGraphQLErrors &&
      totalRepositoriesNotAnalyzed === 0,
    coverageNotes: [...coverageNotes],
  };
}

const getCachedPublicLanguageIntelligence = unstable_cache(
  async (login: string) => fetchPublicLanguageIntelligence(login),
  ["github-public-repository-intelligence-v2"],
  { revalidate: 300 },
);

export async function getPublicLanguageIntelligence(username: string) {
  const login = username.trim();
  if (!isValidGitHubLogin(login)) {
    throw new GitHubLanguageIntelligenceError(
      "Username must be a valid GitHub login.",
      400,
    );
  }
  return getCachedPublicLanguageIntelligence(login.toLowerCase());
}
