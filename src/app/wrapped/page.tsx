import { GitHubWrapped } from "@/components/github-wrapped";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "GitHub Wrapped · Your Year in Code",
  description: "Create and export an animated year-in-code story from public GitHub data, entirely in your browser.",
};

export default async function WrappedPage({ searchParams }: { searchParams: Promise<{ username?: string | string[] }> }) {
  const value = (await searchParams).username;
  const initialUsername = typeof value === "string" ? value : "";
  return <GitHubWrapped initialUsername={initialUsername} />;
}
