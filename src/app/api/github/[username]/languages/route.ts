import {
  getPublicLanguageIntelligence,
  GitHubLanguageIntelligenceError,
} from "@/lib/github-language-intelligence";
import { NextResponse } from "next/server";

export async function GET(
  _request: Request,
  ctx: { params: Promise<{ username: string }> },
) {
  const { username } = await ctx.params;

  try {
    const data = await getPublicLanguageIntelligence(username);
    return NextResponse.json(data, {
      headers: {
        "Cache-Control":
          "public, max-age=0, s-maxage=300, stale-while-revalidate=600",
      },
    });
  } catch (error) {
    if (error instanceof GitHubLanguageIntelligenceError) {
      return NextResponse.json(
        { error: error.message },
        {
          status: error.status,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }
    console.error("GitHub public language analysis failed:", error);
    return NextResponse.json(
      { error: "Unable to load public repository language data." },
      {
        status: 502,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
