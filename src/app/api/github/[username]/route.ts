import { fetchGitHubProfile } from "@/lib/github";
import { NextResponse } from "next/server";

export async function GET(_req: Request, ctx: { params: Promise<{ username: string }> }) {
  const { username } = await ctx.params;
  const result = await fetchGitHubProfile(username);

  if (!result.ok) {
    return NextResponse.json(
      { error: result.message, rateLimit: result.rateLimit },
      { status: result.status }
    );
  }

  return NextResponse.json(result.data);
}
