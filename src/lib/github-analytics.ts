import { githubApiHeaders, parseGitHubRateLimit } from "@/lib/github";
import type {
  MonthlyCommitAnalyticsData,
  MonthlyCommitStat,
  MonthlyRepositoryBreakdown,
  RepositoryCommitStat,
} from "@/lib/types/analytics";

const ANALYTICS_MONTH_COUNT = 12;
const REPOSITORY_PAGE_SIZE = 20;
const MAX_REPOSITORY_PAGES = 100;

type MonthRange = { month: string; label: string; from: Date; to: Date };
type RateLimit = {
  remaining: number | null;
  limit: number | null;
  reset: number | null;
};
type HistoryCount = { totalCount?: number | null };
type CommitTarget = Record<string, HistoryCount | undefined>;
type PublicRepository = {
  id?: string | null;
  nameWithOwner?: string | null;
  url?: string | null;
  isEmpty?: boolean | null;
  isFork?: boolean | null;
  visibility?: string | null;
  owner?: { login?: string | null } | null;
  defaultBranchRef?: { target?: CommitTarget | null } | null;
};
type RepositoryPage = {
  totalCount?: number;
  nodes?: (PublicRepository | null)[] | null;
  pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
};
type GraphQLResponse = {
  data?: {
    rateLimit?: { remaining?: number; limit?: number; resetAt?: string };
    user?: {
      id?: string;
      login?: string;
      repositories?: RepositoryPage | null;
    } | null;
  };
  errors?: { message: string; type?: string }[];
};

export class GitHubAnalyticsError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "GitHubAnalyticsError";
  }
}

function monthRanges(months: number, now: Date): MonthRange[] {
  const currentMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  return Array.from({ length: months }, (_, index) => {
    const from = new Date(
      Date.UTC(
        currentMonth.getUTCFullYear(),
        currentMonth.getUTCMonth() - months + index + 1,
        1,
      ),
    );
    const to =
      index === months - 1
        ? now
        : new Date(
            Date.UTC(
              from.getUTCFullYear(),
              from.getUTCMonth() + 1,
              0,
              23,
              59,
              59,
              999,
            ),
          );
    return {
      month: `${from.getUTCFullYear()}-${String(from.getUTCMonth() + 1).padStart(2, "0")}`,
      label: new Intl.DateTimeFormat("en", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }).format(from),
      from,
      to,
    };
  });
}

function graphqlDate(date: Date) {
  return date.toISOString();
}

function buildUserQuery() {
  return `query PublicAnalyticsUser($login: String!) {
    rateLimit { remaining limit resetAt }
    user(login: $login) { id login }
  }`;
}

function buildPublicRepositoryQuery(ranges: MonthRange[]) {
  const monthlyFields = ranges
    .map(
      (range, index) =>
        `month${index}: history(first: 1, author: { id: $authorId }, since: ${JSON.stringify(graphqlDate(range.from))}, until: ${JSON.stringify(graphqlDate(range.to))}) { totalCount }`,
    )
    .join("\n");

  return `query PublicMonthlyCommitAnalytics($login: String!, $authorId: ID!, $cursor: String) {
    rateLimit { remaining limit resetAt }
    user(login: $login) {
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
          isEmpty
          isFork
          visibility
          owner { login }
          defaultBranchRef {
            target {
              ... on Commit {
                ${monthlyFields}
              }
            }
          }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }`;
}

function updateRateLimit(
  page: GraphQLResponse,
  response: Response,
  current: RateLimit,
): RateLimit {
  const parsed = parseGitHubRateLimit(response);
  const rateLimit = page.data?.rateLimit;
  return {
    remaining: rateLimit?.remaining ?? parsed.remaining ?? current.remaining,
    limit: rateLimit?.limit ?? parsed.limit ?? current.limit,
    reset: rateLimit?.resetAt
      ? Date.parse(rateLimit.resetAt)
      : (parsed.reset ?? current.reset),
  };
}

async function requestGraphQL(
  query: string,
  variables: Record<string, string | null>,
) {
  let response: Response;
  try {
    response = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: { ...githubApiHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
      cache: "no-store",
    });
  } catch {
    throw new GitHubAnalyticsError("Unable to reach GitHub GraphQL.", 502);
  }

  const responseRateLimit = parseGitHubRateLimit(response);
  if (response.status === 401) {
    throw new GitHubAnalyticsError(
      "GitHub rejected GITHUB_TOKEN. Check that it is valid.",
      401,
    );
  }
  if (response.status === 403) {
    throw new GitHubAnalyticsError(
      responseRateLimit.remaining === 0
        ? "GitHub GraphQL rate limit exceeded. Try again after it resets."
        : "GitHub denied the analytics request.",
      403,
    );
  }
  if (!response.ok) {
    throw new GitHubAnalyticsError(
      `GitHub GraphQL request failed (${response.status}).`,
      502,
    );
  }

  const page = (await response.json()) as GraphQLResponse;
  if (page.errors?.length) {
    const message = page.errors.map((error) => error.message).join("; ");
    if (/could not resolve to a user|user not found/i.test(message)) {
      throw new GitHubAnalyticsError("GitHub user not found.", 404);
    }
    if (
      page.errors.some(
        (error) =>
          error.type === "RATE_LIMITED" || /rate limit/i.test(error.message),
      )
    ) {
      throw new GitHubAnalyticsError(
        "GitHub GraphQL rate limit exceeded. Try again after it resets.",
        403,
      );
    }
    throw new GitHubAnalyticsError(
      "GitHub returned incomplete public repository history; no partial analytics were returned.",
      502,
    );
  }

  return { page, response, responseRateLimit };
}

function buildPublicMonthlyBreakdown(
  ranges: MonthRange[],
): MonthlyRepositoryBreakdown[] {
  return ranges.map((range) => ({
    month: range.month,
    repositories: [],
    limitReached: false,
  }));
}

function isEligiblePublicRepository(
  repository: PublicRepository,
  login: string,
): repository is PublicRepository & {
  id: string;
  nameWithOwner: string;
  url: string;
} {
  return (
    repository.visibility === "PUBLIC" &&
    repository.isFork === false &&
    repository.owner?.login?.toLowerCase() === login.toLowerCase() &&
    Boolean(repository.id && repository.nameWithOwner && repository.url)
  );
}

function addRepositoryHistory(
  repository: PublicRepository,
  ranges: MonthRange[],
  breakdown: MonthlyRepositoryBreakdown[],
) {
  if (repository.isEmpty) {
    for (const month of breakdown) {
      month.repositories.push({
        nameWithOwner: repository.nameWithOwner!,
        url: repository.url!,
        commitCount: 0,
      });
    }
    return;
  }

  const target = repository.defaultBranchRef?.target;
  if (!target) {
    throw new GitHubAnalyticsError(
      "GitHub omitted a non-empty public repository's default branch history.",
      502,
    );
  }

  const monthCounts = ranges.map(
    (_, index) => target[`month${index}`]?.totalCount,
  );
  if (monthCounts.some((count) => typeof count !== "number" || count < 0)) {
    throw new GitHubAnalyticsError(
      "GitHub returned incomplete monthly public commit history.",
      502,
    );
  }
  monthCounts.forEach((commitCount, index) => {
    breakdown[index].repositories.push({
      nameWithOwner: repository.nameWithOwner!,
      url: repository.url!,
      commitCount: commitCount as number,
    });
  });
}

function monthlyStatistics(
  ranges: MonthRange[],
  breakdown: MonthlyRepositoryBreakdown[],
): MonthlyCommitStat[] {
  return ranges.map((range, index) => ({
    month: range.month,
    label: range.label,
    commitCount: breakdown[index].repositories.reduce(
      (total, repository) => total + repository.commitCount,
      0,
    ),
  }));
}

function summarizeRepositories(
  breakdown: MonthlyRepositoryBreakdown[],
): RepositoryCommitStat[] {
  const repositories = new Map<string, RepositoryCommitStat>();
  for (const month of breakdown) {
    for (const repository of month.repositories) {
      const existing = repositories.get(repository.nameWithOwner);
      if (existing) existing.commitCount += repository.commitCount;
      else repositories.set(repository.nameWithOwner, { ...repository });
    }
  }
  return [...repositories.values()].sort(
    (left, right) =>
      right.commitCount - left.commitCount ||
      left.nameWithOwner.localeCompare(right.nameWithOwner),
  );
}

function calculateAnalytics(
  login: string,
  ranges: MonthRange[],
  monthlyRepositoryBreakdown: MonthlyRepositoryBreakdown[],
  rateLimit: RateLimit,
): MonthlyCommitAnalyticsData {
  const statistics = monthlyStatistics(ranges, monthlyRepositoryBreakdown);
  const repositories = summarizeRepositories(monthlyRepositoryBreakdown);
  const totalCommitContributions = statistics.reduce(
    (total, month) => total + month.commitCount,
    0,
  );
  const bestPerformingMonth = statistics.reduce<MonthlyCommitStat | null>(
    (best, month) =>
      best === null || month.commitCount > best.commitCount ? month : best,
    null,
  );
  const from = ranges[0].from;
  const to = ranges[ranges.length - 1].to;
  const dayCount =
    Math.floor(
      (Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()) -
        Date.UTC(
          from.getUTCFullYear(),
          from.getUTCMonth(),
          from.getUTCDate(),
        )) /
        86_400_000,
    ) + 1;

  return {
    login,
    months: ranges.length,
    from: graphqlDate(from).slice(0, 10),
    to: graphqlDate(to).slice(0, 10),
    dayCount,
    totalCommitContributions,
    averageMonthlyCommits: totalCommitContributions / ranges.length,
    dailyAverageCommits: dayCount ? totalCommitContributions / dayCount : 0,
    bestPerformingMonth: bestPerformingMonth?.commitCount
      ? bestPerformingMonth
      : null,
    monthlyStatistics: statistics,
    dailyContributions: [],
    totalContributions: null,
    dailyContributionCalendarAvailable: false,
    repositoryBreakdown: repositories,
    repositoryBreakdownLimitReached: false,
    monthlyRepositoryBreakdown,
    rateLimit,
  };
}

export async function fetchMonthlyCommitAnalytics(
  login: string,
): Promise<MonthlyCommitAnalyticsData> {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    throw new GitHubAnalyticsError(
      "Monthly commit analytics requires GITHUB_TOKEN. Set it on the server and restart the app.",
      503,
    );
  }

  const ranges = monthRanges(ANALYTICS_MONTH_COUNT, new Date());
  const identityResult = await requestGraphQL(buildUserQuery(), { login });
  const user = identityResult.page.data?.user;
  if (!user) throw new GitHubAnalyticsError("GitHub user not found.", 404);
  if (!user.id)
    throw new GitHubAnalyticsError(
      "GitHub did not return the public user identifier needed for commit attribution.",
      502,
    );

  const query = buildPublicRepositoryQuery(ranges);
  const monthlyRepositoryBreakdown = buildPublicMonthlyBreakdown(ranges);
  const visitedRepositories = new Set<string>();
  let cursor: string | null = null;
  let totalEligibleRepositories: number | null = null;
  let paginationComplete = false;
  let pagesFetched = 0;
  let rateLimit = updateRateLimit(
    identityResult.page,
    identityResult.response,
    identityResult.responseRateLimit,
  );

  while (pagesFetched < MAX_REPOSITORY_PAGES) {
    const result = await requestGraphQL(query, {
      login,
      authorId: user.id,
      cursor,
    });
    const connection = result.page.data?.user?.repositories;
    if (!connection) {
      throw new GitHubAnalyticsError(
        "GitHub omitted the public repository page; no partial analytics were returned.",
        502,
      );
    }
    rateLimit = updateRateLimit(result.page, result.response, rateLimit);
    totalEligibleRepositories ??= connection.totalCount ?? null;
    if (totalEligibleRepositories === null) {
      throw new GitHubAnalyticsError(
        "GitHub did not return the public repository count; no partial analytics were returned.",
        502,
      );
    }

    for (const repository of connection.nodes ?? []) {
      if (!repository || !isEligiblePublicRepository(repository, login)) {
        throw new GitHubAnalyticsError(
          "GitHub returned a repository outside the public owner filter; no analytics were returned.",
          502,
        );
      }
      if (visitedRepositories.has(repository.id)) continue;
      visitedRepositories.add(repository.id);
      addRepositoryHistory(repository, ranges, monthlyRepositoryBreakdown);
    }

    pagesFetched += 1;
    const pageInfo = connection.pageInfo;
    if (!pageInfo?.hasNextPage) {
      paginationComplete = true;
      break;
    }
    if (!pageInfo.endCursor || pageInfo.endCursor === cursor) {
      throw new GitHubAnalyticsError(
        "GitHub pagination stopped early; no partial analytics were returned.",
        502,
      );
    }
    cursor = pageInfo.endCursor;
  }

  if (
    !paginationComplete ||
    visitedRepositories.size !== totalEligibleRepositories
  ) {
    throw new GitHubAnalyticsError(
      "GitHub has more eligible repositories than this endpoint can analyze completely; no partial analytics were returned.",
      503,
    );
  }

  return calculateAnalytics(
    login,
    ranges,
    monthlyRepositoryBreakdown,
    rateLimit,
  );
}
