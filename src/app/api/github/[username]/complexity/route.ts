import { githubApiHeaders } from "@/lib/github";
import { NextResponse } from "next/server";

const SOURCE_EXTENSIONS: Record<string, string> = {
  ts: "TypeScript", tsx: "TypeScript JSX", js: "JavaScript", jsx: "JavaScript JSX", mjs: "JavaScript", cjs: "JavaScript",
  py: "Python", java: "Java", kt: "Kotlin", go: "Go", rs: "Rust", c: "C", h: "C/C++ Header", cc: "C++", cpp: "C++", cs: "C#",
  rb: "Ruby", php: "PHP", swift: "Swift", scala: "Scala", sh: "Shell", bash: "Shell", sql: "SQL", vue: "Vue", svelte: "Svelte",
  html: "HTML", css: "CSS", scss: "SCSS", less: "LESS", dart: "Dart", r: "R", jl: "Julia", ex: "Elixir", exs: "Elixir",
};
const MAX_ANALYZED_FILES = 80;
const MAX_FILE_BYTES = 300_000;

type TreeFile = { path: string; type: string; size?: number; sha: string };

function isIgnoredPath(path: string) {
  return /(^|\/)(node_modules|vendor|dist|build|coverage|\.next|target|\.git|Pods)(\/|$)/i.test(path) || /\.(min|bundle)\.(js|css)$/i.test(path);
}

function extensionOf(path: string) {
  const filename = path.split("/").pop() ?? path;
  const dot = filename.lastIndexOf(".");
  return dot < 0 ? "" : filename.slice(dot + 1).toLowerCase();
}

async function githubJson<T>(url: string) {
  const response = await fetch(url, { headers: githubApiHeaders(), cache: "no-store" });
  if (!response.ok) throw new Error(response.status === 404 ? "Repository or source tree was not found." : response.status === 403 ? "GitHub rate limit or access limit reached. Try again later or configure GITHUB_TOKEN." : `GitHub request failed (${response.status}).`);
  return await response.json() as T;
}

export async function POST(request: Request, context: { params: Promise<{ username: string }> }) {
  const { username } = await context.params;
  let body: { repository?: unknown };
  try { body = await request.json() as { repository?: unknown }; }
  catch { return NextResponse.json({ error: "Repository name is required." }, { status: 400 }); }
  if (typeof body.repository !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(body.repository)) {
    return NextResponse.json({ error: "Enter a valid repository name." }, { status: 400 });
  }

  try {
    const base = `https://api.github.com/repos/${encodeURIComponent(username)}/${encodeURIComponent(body.repository)}`;
    const repo = await githubJson<{ private?: boolean; owner?: { login?: string }; default_branch?: string }>(base);
    if (repo.private || repo.owner?.login?.toLowerCase() !== username.toLowerCase() || !repo.default_branch) {
      return NextResponse.json({ error: "Only a public repository owned by this profile can be analyzed." }, { status: 403 });
    }
    const tree = await githubJson<{ tree?: TreeFile[]; truncated?: boolean }>(`${base}/git/trees/${encodeURIComponent(repo.default_branch)}?recursive=1`);
    const candidates = (tree.tree ?? []).filter((entry) => entry.type === "blob" && !isIgnoredPath(entry.path) && Boolean(SOURCE_EXTENSIONS[extensionOf(entry.path)]));
    const fileTypeCounts = new Map<string, number>();
    for (const file of candidates) {
      const type = SOURCE_EXTENSIONS[extensionOf(file.path)];
      fileTypeCounts.set(type, (fileTypeCounts.get(type) ?? 0) + 1);
    }
    const analyzable = candidates.filter((file) => (file.size ?? 0) <= MAX_FILE_BYTES).slice(0, MAX_ANALYZED_FILES);
    const skippedOversized = candidates.filter((file) => (file.size ?? 0) > MAX_FILE_BYTES).length;
    const results: { path: string; bytes: number; lines: number; branches: number }[] = [];
    for (let index = 0; index < analyzable.length; index += 5) {
      const batch = analyzable.slice(index, index + 5);
      const values = await Promise.all(batch.map(async (file) => {
        const url = `https://raw.githubusercontent.com/${encodeURIComponent(username)}/${encodeURIComponent(body.repository as string)}/${encodeURIComponent(repo.default_branch!)}/${file.path.split("/").map(encodeURIComponent).join("/")}`;
        const response = await fetch(url, { headers: githubApiHeaders(), cache: "no-store" });
        if (!response.ok) return null;
        const text = await response.text();
        if (new TextEncoder().encode(text).byteLength > MAX_FILE_BYTES || text.includes("\u0000")) return null;
        const lines = text.split(/\r?\n/);
        const nonBlankLines = lines.reduce((count, line) => count + (line.trim() ? 1 : 0), 0);
        const branches = (text.match(/\b(?:if|else\s+if|for|while|case|catch)\b|\?\s*(?!\.)|&&|\|\|/g) ?? []).length;
        return { path: file.path, bytes: new TextEncoder().encode(text).byteLength, lines: nonBlankLines, branches };
      }));
      results.push(...values.filter((value): value is NonNullable<typeof value> => value !== null));
    }
    const totalLoc = results.reduce((sum, file) => sum + file.lines, 0);
    const largeFiles = results.filter((file) => file.lines >= 300 || file.bytes >= 100_000).sort((a, b) => b.lines - a.lines || b.bytes - a.bytes).slice(0, 10);
    const notes = [];
    if (tree.truncated) notes.push("GitHub marked the recursive tree as truncated; file counts may be incomplete.");
    if (candidates.length > MAX_ANALYZED_FILES) notes.push(`Content analysis was capped at ${MAX_ANALYZED_FILES} source files.`);
    if (skippedOversized) notes.push(`${skippedOversized} source files over 300 KB were excluded from line and heuristic counts.`);
    if (results.length < analyzable.length) notes.push(`${analyzable.length - results.length} source files could not be downloaded and analyzed.`);
    return NextResponse.json({
      repository: `${username}/${body.repository}`,
      defaultBranch: repo.default_branch,
      sourceFileCount: candidates.length,
      analyzedFileCount: results.length,
      nonBlankSourceLines: totalLoc,
      fileTypeDistribution: [...fileTypeCounts.entries()].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count),
      largeFiles,
      basicIndicators: {
        filesAtLeast300Lines: results.filter((file) => file.lines >= 300).length,
        largestFileLines: results.reduce((max, file) => Math.max(max, file.lines), 0),
        averageNonBlankLinesPerAnalyzedFile: results.length ? Math.round(totalLoc / results.length) : 0,
        branchLikeTokens: results.reduce((sum, file) => sum + file.branches, 0),
      },
      coverageComplete: !tree.truncated && results.length === candidates.length,
      notes,
      disclaimer: "Static code analysis only. These counts and token heuristics are not a complete code-quality, maintainability, security, or runtime assessment.",
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to analyze repository source." }, { status: 502 });
  }
}
