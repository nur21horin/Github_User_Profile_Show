import Groq, { APIError } from "groq-sdk";
import { fetchGitHubProfile } from "@/lib/github";
import { fetchMonthlyCommitAnalytics } from "@/lib/github-analytics";
import { getPublicLanguageIntelligence } from "@/lib/github-language-intelligence";
import { NextResponse } from "next/server";

const PROFILE_PROMPT = `You are an evidence-based developer profile analyst. Analyze only the supplied public GitHub evidence. Never infer competence, seniority, employment, or intent from repository names or activity counts. Clearly distinguish direct observations from cautious patterns. Mention the evidence scope and any unavailable data. Return concise Markdown with exactly these headings: Profile summary; Evidence-based strengths; Primary programming languages; Project patterns; Areas with insufficient evidence; Recommendations. Every strength and project pattern must cite concrete supplied metrics or repository examples. Recommendations must be practical and proportionate to the evidence.`;

const CAREER_PATHS = ["Frontend Developer", "Backend Developer", "Full Stack Developer", "AI/ML Engineer", "Data Scientist"] as const;
type CareerPath = (typeof CAREER_PATHS)[number];

function careerPrompt(path: CareerPath) {
  return `You are an evidence-based career readiness analyst. Evaluate this public GitHub evidence for the selected path: ${path}. Use only the supplied evidence. Do not claim a person is qualified or unqualified and do not infer employment, seniority, or real-world proficiency. Compare evidence to common public project signals for the path, while saying that repository evidence is incomplete. Distinguish demonstrated evidence from missing evidence; absence from GitHub does not prove absence of a skill. Make every demonstrated skill cite a specific language, repository, project detail, or activity metric. Suggest 3 practical portfolio projects targeted to gaps. Return concise Markdown with exactly these headings: Role fit overview; Demonstrated skills; Missing evidence; Suggested projects; Next steps. Keep recommendations specific and achievable.`;
}

export async function POST(_request: Request, context: { params: Promise<{ username: string }> }) {
  const { username } = await context.params;
  let careerPath: CareerPath | null = null;
  try {
    const body = await _request.json() as { careerPath?: unknown };
    if (typeof body.careerPath === "string" && CAREER_PATHS.includes(body.careerPath as CareerPath)) careerPath = body.careerPath as CareerPath;
  } catch {
    // An empty body requests the general profile analysis.
  }
  const profileResult = await fetchGitHubProfile(username);
  if (!profileResult.ok) return NextResponse.json({ error: profileResult.message }, { status: profileResult.status });

  const profile = profileResult.data;
  const [languageResult, activityResult] = await Promise.allSettled([
    getPublicLanguageIntelligence(profile.user.login),
    fetchMonthlyCommitAnalytics(profile.user.login),
  ]);
  const languages = languageResult.status === "fulfilled" ? languageResult.value : null;
  const activity = activityResult.status === "fulfilled" ? activityResult.value : null;
  const evidence = {
    profile: {
      username: profile.user.login,
      displayName: profile.user.name,
      bio: profile.user.bio,
      publicRepositoryCount: profile.user.public_repos,
      followers: profile.user.followers,
      accountCreatedAt: profile.user.created_at,
      repositoriesReturned: profile.allRepos.length,
      repositoryListScope: "public, owned, non-fork, non-archived repositories returned by the GitHub REST API; it may be capped for very large accounts",
      repositories: profile.allRepos.slice(0, 30).map((repository) => ({
        name: repository.name,
        description: repository.description,
        language: repository.language,
        stars: repository.stargazers_count,
      })),
    },
    languageAnalysis: languages ? {
      analyzedRepositories: languages.successfullyAnalyzedRepositories,
      totalEligibleRepositories: languages.totalEligibleRepositories,
      coverageComplete: languages.coverageComplete,
      languages: languages.languages.slice(0, 12).map(({ name, percentage, bytes }) => ({ name, percentage: Number(percentage.toFixed(1)), bytes })),
      notes: languages.coverageNotes,
    } : { unavailable: "GitHub language analysis was unavailable for this profile." },
    publicCommitActivity: activity ? {
      period: { from: activity.from, to: activity.to },
      totalCommitContributions: activity.totalCommitContributions,
      averageMonthlyCommits: activity.averageMonthlyCommits,
      monthlyStatistics: activity.monthlyStatistics.map(({ label, commitCount }) => ({ month: label, commits: commitCount })),
      repositoryBreakdown: activity.repositoryBreakdown.slice(0, 8).map(({ nameWithOwner, commitCount }) => ({ repository: nameWithOwner, commits: commitCount })),
    } : { unavailable: "GitHub public commit analytics were unavailable for this profile." },
  };

  const apiKey = (process.env.GROQ_API_KEY ?? process.env.GROQ_API)?.trim();
  if (!apiKey) return NextResponse.json({ error: "Groq is not configured. Set GROQ_API_KEY in the project-root .env.local file and restart the app." }, { status: 503 });
  const groq = new Groq({ apiKey });
  try {
    const completion = await groq.chat.completions.create({
      model: process.env.GROQ_MODEL ?? "llama-3.3-70b-versatile",
      messages: [
        { role: "system", content: careerPath ? careerPrompt(careerPath) : PROFILE_PROMPT },
        { role: "user", content: `${careerPath ? `Analyze readiness evidence for ${careerPath}.` : "Analyze this public GitHub evidence."} Keep the result useful and concise.\n\n${JSON.stringify(evidence)}` },
      ],
      temperature: 0.2,
      max_tokens: 1400,
    });
    const summary = completion.choices[0]?.message.content?.trim();
    if (!summary) return NextResponse.json({ error: "Groq returned an empty profile analysis." }, { status: 502 });
    return NextResponse.json({ summary, generatedAt: new Date().toISOString(), evidenceScope: { repositoriesReturned: profile.allRepos.length, languageAnalysisAvailable: languages !== null, activityAnalysisAvailable: activity !== null } }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Groq request failed";
    const status = error instanceof APIError && error.status ? error.status : 502;
    console.error("Groq developer intelligence failed:", message);
    return NextResponse.json({ error: message }, { status });
  }
}
