export type RepositoryLanguageEntry = {
  name: string;
  bytes: number;
  percentage: number;
};

export type RepositoryLanguageAnalysis = {
  nameWithOwner: string;
  url: string;
  totalLanguageBytes: number;
  languages: RepositoryLanguageEntry[];
};

export type UnanalyzedRepository = {
  nameWithOwner: string;
  reason: string;
};

export type LanguageIntelligenceData = {
  login: string;
  totalEligibleRepositories: number | null;
  successfullyAnalyzedRepositories: number;
  repositoriesNotAnalyzed: UnanalyzedRepository[];
  unresolvedRepositoryCount: number | null;
  totalRepositoriesNotAnalyzed: number | null;
  totalLanguageBytes: number;
  languages: RepositoryLanguageEntry[];
  repositories: RepositoryLanguageAnalysis[];
  coverageComplete: boolean;
  coverageNotes: string[];
};