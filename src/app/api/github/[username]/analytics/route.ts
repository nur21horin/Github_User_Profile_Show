import {
  fetchMonthlyCommitAnalytics,
  GitHubAnalyticsError,
} from "@/lib/github-analytics";
import { NextResponse } from "next/server";

export async function GET(
  _request: Request,
  ctx: { params: Promise<{ username: string }> },
) {
  const { username } = await ctx.params;
  const login = username.trim();

  if (!login) {
    return NextResponse.json(
      { error: "Username is required." },
      { status: 400 },
    );
  }

  try {
    const data = await fetchMonthlyCommitAnalytics(login);
    return NextResponse.json(data, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof GitHubAnalyticsError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("GitHub monthly analytics failed:", error);
    return NextResponse.json(
      { error: "Unable to load GitHub commit analytics." },
      { status: 502 },
    );
  }
}
