export type MonthlyCommitStat = {
  month: string;
  label: string;
  commitCount: number;
};

export type DailyContribution = {
  date: string;
  contributionCount: number;
  contributionLevel:
    | "NONE"
    | "FIRST_QUARTILE"
    | "SECOND_QUARTILE"
    | "THIRD_QUARTILE"
    | "FOURTH_QUARTILE";
};

export type RepositoryCommitStat = {
  nameWithOwner: string;
  url: string;
  commitCount: number;
};

export type MonthlyRepositoryBreakdown = {
  month: string;
  repositories: RepositoryCommitStat[];
  limitReached: boolean;
};

export type MonthlyCommitAnalyticsData = {
  login: string;
  months: number;
  from: string;
  to: string;
  dayCount: number;
  totalCommitContributions: number;
  averageMonthlyCommits: number;
  dailyAverageCommits: number;
  bestPerformingMonth: MonthlyCommitStat | null;
  monthlyStatistics: MonthlyCommitStat[];
  dailyContributions: DailyContribution[];
  totalContributions: number | null;
  dailyContributionCalendarAvailable: boolean;
  repositoryBreakdown: RepositoryCommitStat[];
  repositoryBreakdownLimitReached: boolean;
  monthlyRepositoryBreakdown: MonthlyRepositoryBreakdown[];
  rateLimit: {
    remaining: number | null;
    limit: number | null;
    reset: number | null;
  };
};
