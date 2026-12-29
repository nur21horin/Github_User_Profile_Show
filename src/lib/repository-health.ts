import type {
  HealthCheckResult,
  HealthCheckState,
  RepositoryHealthRecord,
  RepositoryHealthSummary,
} from "@/lib/types/repository-health";

const HEALTH_CHECK_WEIGHTS = {
  readme: 40,
  description: 20,
  license: 20,
  recentActivity: 20,
} as const;

type TreeEntry = { name?: string | null; type?: string | null };

export type RepositoryHealthInput = {
  nameWithOwner: string;
  url: string;
  archived?: boolean | null;
  empty?: boolean | null;
  description?: string | null;
  license?: { spdxId?: string | null; name?: string | null } | null;
  pushedAt?: string | null;
  rootEntries?: (TreeEntry | null)[] | null;
  githubEntries?: (TreeEntry | null)[] | null;
  docsEntries?: (TreeEntry | null)[] | null;
  queryIncomplete: boolean;
};

function check(state: HealthCheckState, points: number): HealthCheckResult {
  return { state, points: state === "present" ? points : 0, weight: points };
}

function isReadme(name: string | null | undefined) {
  return name != null && /^readme(?:\.[^/]*)?$/i.test(name);
}

function findDirectory(entries: (TreeEntry | null)[], name: string) {
  return entries.find((entry) => entry?.name === name);
}

function hasReadme(entries: (TreeEntry | null)[] | null | undefined) {
  return entries?.some((entry) => isReadme(entry?.name)) ?? false;
}

function evaluateReadme(input: RepositoryHealthInput): HealthCheckResult {
  const rootEntries = input.rootEntries;
  if (rootEntries == null) return check("unknown", HEALTH_CHECK_WEIGHTS.readme);
  if (hasReadme(rootEntries)) return check("present", HEALTH_CHECK_WEIGHTS.readme);

  const githubDirectory = findDirectory(rootEntries, ".github");
  const docsDirectory = findDirectory(rootEntries, "docs");
  const githubIsDirectory = githubDirectory?.type?.toLowerCase() === "tree";
  const docsIsDirectory = docsDirectory?.type?.toLowerCase() === "tree";

  if (githubIsDirectory && input.githubEntries == null) {
    return check("unknown", HEALTH_CHECK_WEIGHTS.readme);
  }
  if (docsIsDirectory && input.docsEntries == null) {
    return check("unknown", HEALTH_CHECK_WEIGHTS.readme);
  }
  if (
    (githubIsDirectory && hasReadme(input.githubEntries)) ||
    (docsIsDirectory && hasReadme(input.docsEntries))
  ) {
    return check("present", HEALTH_CHECK_WEIGHTS.readme);
  }
  return check("missing", HEALTH_CHECK_WEIGHTS.readme);
}

function unknownChecks() {
  return {
    readme: check("unknown", HEALTH_CHECK_WEIGHTS.readme),
    description: check("unknown", HEALTH_CHECK_WEIGHTS.description),
    license: check("unknown", HEALTH_CHECK_WEIGHTS.license),
    recentActivity: check("unknown", HEALTH_CHECK_WEIGHTS.recentActivity),
  };
}

function pointsForChecks(checks: RepositoryHealthRecord["checks"]) {
  const allChecks = Object.values(checks);
  return {
    earnedPoints: allChecks.reduce((total, result) => total + result.points, 0),
    evaluatedPoints: allChecks.reduce(
      (total, result) => total + (result.state === "unknown" ? 0 : result.weight),
      0,
    ),
    fullyAnalyzed: allChecks.every((result) => result.state !== "unknown"),
  };
}

export function analyzeRepositoryHealth(
  input: RepositoryHealthInput,
  now: Date,
): RepositoryHealthRecord {
  const eligibilityKnown = typeof input.archived === "boolean" && typeof input.empty === "boolean";
  const excludedReason = input.archived === true
    ? "Archived repositories are excluded from scoring."
    : input.empty === true
      ? "Empty repositories are excluded from scoring."
      : null;
  const eligibleForScore = excludedReason
    ? false
    : eligibilityKnown
      ? true
      : null;
  const checks = input.queryIncomplete || eligibleForScore !== true
    ? unknownChecks()
    : {
        readme: evaluateReadme(input),
        description: check(
          input.description === undefined
            ? "unknown"
            : input.description?.trim()
              ? "present"
              : "missing",
          HEALTH_CHECK_WEIGHTS.description,
        ),
        license: check(
          input.license === undefined
            ? "unknown"
            : input.license
              ? "present"
              : "missing",
          HEALTH_CHECK_WEIGHTS.license,
        ),
        recentActivity: (() => {
          if (input.pushedAt === undefined) {
            return check("unknown", HEALTH_CHECK_WEIGHTS.recentActivity);
          }
          if (input.pushedAt === null) {
            return check("missing", HEALTH_CHECK_WEIGHTS.recentActivity);
          }
          const pushedAt = Date.parse(input.pushedAt);
          if (!Number.isFinite(pushedAt)) {
            return check("unknown", HEALTH_CHECK_WEIGHTS.recentActivity);
          }
          const twelveMonthsAgo = new Date(now);
          twelveMonthsAgo.setUTCMonth(twelveMonthsAgo.getUTCMonth() - 12);
          return check(
            pushedAt >= twelveMonthsAgo.getTime() ? "present" : "missing",
            HEALTH_CHECK_WEIGHTS.recentActivity,
          );
        })(),
      };
  const { earnedPoints, evaluatedPoints, fullyAnalyzed } = pointsForChecks(checks);
  const score = eligibleForScore === true && evaluatedPoints > 0
    ? (earnedPoints / evaluatedPoints) * 100
    : null;

  return {
    nameWithOwner: input.nameWithOwner,
    url: input.url,
    archived: input.archived ?? null,
    empty: input.empty ?? null,
    eligibleForScore,
    excludedReason,
    checks,
    earnedPoints,
    evaluatedPoints,
    score,
    fullyAnalyzed: eligibleForScore === true && fullyAnalyzed,
  };
}

export function summarizeRepositoryHealth(
  repositories: RepositoryHealthRecord[],
  totalEligibleRepositories: number | null,
  paginationComplete: boolean,
  partialGraphQLErrors: boolean,
): RepositoryHealthSummary {
  const healthEligibleRepositories = repositories.filter(
    (repository) => repository.eligibleForScore === true,
  ).length;
  const successfullyAnalyzedRepositories = repositories.filter(
    (repository) => repository.fullyAnalyzed,
  ).length;
  const repositoriesNotFullyAnalyzed = repositories.filter(
    (repository) =>
      repository.eligibleForScore === true && !repository.fullyAnalyzed,
  ).length;
  const unknownEligibilityRepositories = repositories.filter(
    (repository) => repository.eligibleForScore === null,
  ).length;
  const excludedFromScoring = repositories.filter(
    (repository) => repository.eligibleForScore === false,
  ).length;
  const unvisitedRepositories = totalEligibleRepositories === null
    ? null
    : Math.max(0, totalEligibleRepositories - repositories.length);
  const validScores = repositories.flatMap((repository) =>
    repository.score === null ? [] : [repository.score],
  );
  const coverageNotes: string[] = [];

  if (totalEligibleRepositories === null) {
    coverageNotes.push("GitHub did not return the total public repository count.");
  }
  if (!paginationComplete) {
    coverageNotes.push("Repository pagination did not complete; unvisited repositories have unknown health.");
  }
  if (partialGraphQLErrors) {
    coverageNotes.push("GitHub returned partial GraphQL errors; affected repository checks remain Unknown.");
  }
  if (unvisitedRepositories != null && unvisitedRepositories > 0) {
    coverageNotes.push(`${unvisitedRepositories} eligible repositories were not returned in the fetched pages.`);
  }
  if (repositoriesNotFullyAnalyzed + unknownEligibilityRepositories > 0) {
    coverageNotes.push("Some repository checks or scoring eligibility could not be confirmed and remain Unknown.");
  }

  const coverageComplete = paginationComplete &&
    !partialGraphQLErrors &&
    unvisitedRepositories === 0 &&
    unknownEligibilityRepositories === 0 &&
    repositoriesNotFullyAnalyzed === 0;

  return {
    totalEligibleRepositories,
    healthEligibleRepositories,
    successfullyAnalyzedRepositories,
    repositoriesNotFullyAnalyzed,
    unknownEligibilityRepositories,
    unvisitedRepositories,
    excludedFromScoring,
    overallScore: validScores.length
      ? validScores.reduce((total, score) => total + score, 0) / validScores.length
      : null,
    repositories,
    coverageComplete,
    coverageNotes,
  };
}