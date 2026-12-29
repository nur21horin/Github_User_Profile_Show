import { RepositoryHealthDashboard } from "@/components/repository-health-dashboard";
import { MonthlyCommitAnalytics } from "@/components/monthly-commit-analytics";
import { ShareProfileLink } from "@/components/share-profile-link";
import { DeveloperIntelligence } from "@/components/developer-intelligence";
import { CareerReadinessAnalyzer } from "@/components/career-readiness-analyzer";
import { ComplexityAnalyzer } from "@/components/complexity-analyzer";
import { ProfileCardGenerator } from "@/components/profile-card-generator";
import { fetchGitHubProfile } from "@/lib/github";
import { getPublicLanguageIntelligence, GitHubLanguageIntelligenceError } from "@/lib/github-language-intelligence";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";

type PageProps = { params: Promise<{ username: string }> };

async function loadProfile(username: string) {
  const result = await fetchGitHubProfile(username);
  return result.ok ? result.data : null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { username } = await params;
  const profile = await loadProfile(username);
  if (!profile) return { title: "Developer profile not found" };
  const { user } = profile;
  const title = `${user.name || user.login} · Developer Profile`;
  const description = user.bio?.trim() || `Explore ${user.login}'s public repositories and developer profile on GitHub Usersearch.`;
  const image = `/user/${encodeURIComponent(user.login)}/opengraph-image`;
  return {
    title,
    description,
    alternates: { canonical: `/user/${encodeURIComponent(user.login)}` },
    openGraph: { title, description, type: "profile", url: `/user/${encodeURIComponent(user.login)}`, images: [{ url: image, width: 1200, height: 630, alt: `${user.login} developer profile` }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function PublicDeveloperProfile({ params }: PageProps) {
  const { username } = await params;
  const profile = await loadProfile(username);
  if (!profile) notFound();
  const { user, allRepos } = profile;
  let intelligence = null;
  try {
    intelligence = await getPublicLanguageIntelligence(user.login);
  } catch (error) {
    if (!(error instanceof GitHubLanguageIntelligenceError)) throw error;
  }
  const totalStars = allRepos.reduce((total, repository) => total + repository.stargazers_count, 0);

  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl space-y-6 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className="text-sm font-semibold text-slate-700 hover:text-[#167f70] dark:text-slate-200">GitHub Usersearch</Link>
        <div className="flex flex-wrap gap-2"><ShareProfileLink username={user.login} /><Link href={`/wrapped?username=${encodeURIComponent(user.login)}`} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500">Create Wrapped</Link><a href={`https://github.com/${user.login}`} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-white dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5">View GitHub profile ↗</a></div>
      </header>

      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white/90 shadow-sm dark:border-white/10 dark:bg-[#1E293B]/85">
        <div className="h-28 bg-gradient-to-r from-[#167f70]/30 via-sky-500/20 to-indigo-500/25" />
        <div className="relative -mt-12 flex flex-wrap items-end gap-5 px-5 pb-5 sm:px-7">
          <Image src={user.avatar_url} alt={`${user.login}'s avatar`} width={104} height={104} priority className="rounded-2xl border-4 border-white shadow-md dark:border-[#1E293B]" />
          <div className="min-w-0 flex-1 pb-1">
            <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#167f70] dark:text-[#3DBFA8]">Public developer profile</p>
            <h1 className="mt-1 truncate text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">{user.name || user.login}</h1>
            <a href={user.html_url} target="_blank" rel="noreferrer" className="text-sm text-sky-700 hover:underline dark:text-sky-300">@{user.login}</a>
            {user.bio && <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">{user.bio}</p>}
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-px border-t border-slate-200 bg-slate-200 dark:border-white/10 dark:bg-white/10 sm:grid-cols-4">
          {[["Followers", user.followers.toLocaleString()], ["Following", user.following.toLocaleString()], ["Public repositories", user.public_repos.toLocaleString()], ["Stars on loaded repos", totalStars.toLocaleString()]].map(([label, value]) => (
            <div key={label} className="bg-white px-4 py-3 dark:bg-[#1E293B]"><dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt><dd className="mt-1 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">{value}</dd></div>
          ))}
        </dl>
      </section>

      <section className="rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm dark:border-white/10 dark:bg-[#1E293B]/85">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Public repositories</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Owned, non-fork, non-archived repositories, ordered by stars.</p>
        {allRepos.length ? <ul className="mt-3 grid gap-2 sm:grid-cols-2">{allRepos.slice(0, 12).map((repository) => <li key={repository.id}><a href={repository.html_url} target="_blank" rel="noreferrer" className="block h-full rounded-xl border border-slate-200 p-3 transition hover:border-[#167f70]/50 dark:border-white/10"><span className="flex items-center justify-between gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100"><span className="truncate">{repository.name}</span><span className="shrink-0 text-xs text-amber-600">★ {repository.stargazers_count}</span></span>{repository.description && <span className="mt-1 line-clamp-2 block text-xs text-slate-500 dark:text-slate-400">{repository.description}</span>}<span className="mt-2 block text-[10px] text-slate-500 dark:text-slate-400">{repository.language || "Language not specified"}</span></a></li>)}</ul> : <p className="mt-3 text-sm text-slate-500">No public repositories found.</p>}
      </section>

      <ProfileCardGenerator user={user} repositories={allRepos} languages={intelligence?.languages ?? []} />

      <ComplexityAnalyzer username={user.login} repositories={allRepos} />

      <MonthlyCommitAnalytics username={user.login} />
      <DeveloperIntelligence username={user.login} />
      <CareerReadinessAnalyzer username={user.login} />

      {intelligence ? <>
        <section className="rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm dark:border-white/10 dark:bg-[#1E293B]/85">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Language analytics</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Based on source code bytes in {intelligence.successfullyAnalyzedRepositories} analyzed public repositories.</p>
          <div className="mt-4 space-y-3">{intelligence.languages.slice(0, 8).map((language) => <div key={language.name}><div className="mb-1 flex justify-between gap-3 text-xs"><span className="font-medium text-slate-700 dark:text-slate-200">{language.name}</span><span className="tabular-nums text-slate-500 dark:text-slate-400">{language.percentage.toFixed(1)}%</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700"><div className="h-full rounded-full bg-[#167f70] dark:bg-[#3DBFA8]" style={{ width: `${language.percentage}%` }} /></div></div>)}</div>
        </section>
        <RepositoryHealthDashboard data={intelligence.repositoryHealth} />
      </> : <section className="rounded-2xl border border-amber-300/70 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-400/20 dark:bg-amber-950/30 dark:text-amber-100"><h2 className="font-semibold">Language and health analysis unavailable</h2><p className="mt-1 text-xs">Profile and repository data are available. Detailed language and health analysis needs the server GitHub token and GitHub GraphQL access.</p></section>}

      <footer className="pb-4 text-center text-xs text-slate-500 dark:text-slate-400">Profile URL: <span className="font-medium">/user/{user.login}</span></footer>
    </main>
  );
}
