export type HealthCheckState = "present" | "missing" | "unknown";

export type HealthCheckResult = {
  state: HealthCheckState;
  points: number;
  weight: number;
};

export type RepositoryHealthChecks = {
  readme: HealthCheckResult;
  description: HealthCheckResult;
  license: HealthCheckResult;
  recentActivity: HealthCheckResult;
};

export type RepositoryHealthRecord = {
  nameWithOwner: string;
  url: string;
  archived: boolean | null;
  empty: boolean | null;
  eligibleForScore: boolean | null;
  excludedReason: string | null;
  checks: RepositoryHealthChecks;
  earnedPoints: number;
  evaluatedPoints: number;
  score: number | null;
  fullyAnalyzed: boolean;
};

export type RepositoryHealthSummary = {
  totalEligibleRepositories: number | null;
  healthEligibleRepositories: number;
  successfullyAnalyzedRepositories: number;
  repositoriesNotFullyAnalyzed: number;
  unknownEligibilityRepositories: number;
  unvisitedRepositories: number | null;
  excludedFromScoring: number;
  overallScore: number | null;
  repositories: RepositoryHealthRecord[];
  coverageComplete: boolean;
  coverageNotes: string[];
};