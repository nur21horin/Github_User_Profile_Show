export type GitHubUser = {
  login: string;
  id: number;
  avatar_url: string;
  html_url: string;
  name: string | null;
  bio: string | null;
  company: string | null;
  location: string | null;
  blog: string | null;
  public_repos: number;
  followers: number;
  following: number;
  created_at: string;
};

export type GitHubRepo = {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  language: string | null;
  fork: boolean;
  archived: boolean;
};

export type GitHubProfilePayload = {
  user: GitHubUser;
  /** Top repositories by stars (same as first slice of `allRepos`). */
  repos: GitHubRepo[];
  /** All loaded public repos (non-fork, non-archived), sorted by stars desc. */
  allRepos: GitHubRepo[];
  rateLimit: {
    remaining: number | null;
    limit: number | null;
    reset: number | null;
  };
};
