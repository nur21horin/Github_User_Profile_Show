"use client";

import { ChatAssistant } from "@/components/chat-assistant";
import { GitHubExplorer } from "@/components/github-explorer";
import { ThemeToggle } from "@/components/theme-toggle";
import Link from "next/link";

export function Dashboard() {
  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 dark:bg-zinc-950">
      <header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-white/80 backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-950/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div>
            <Link href="/" className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              GitHub Usersearch
            </Link>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Profiles + AI chat in one dashboard</p>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6 lg:grid lg:grid-cols-5 lg:items-start lg:gap-10">
        <section className="lg:col-span-3">
          <GitHubExplorer />
        </section>
        <section className="lg:col-span-2 lg:sticky lg:top-24">
          <ChatAssistant />
        </section>
      </main>

      <footer className="border-t border-zinc-200/80 py-6 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-500">
        Built with Next.js · GitHub API · Optional OpenAI
      </footer>
    </div>
  );
}
