"use client";

import { useState } from "react";

export function ShareProfileLink({ username }: { username: string }) {
  const [copied, setCopied] = useState(false);
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/user/${encodeURIComponent(username)}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }
  return <button type="button" onClick={() => void copyLink()} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-white dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5">{copied ? "Link copied" : "Copy share link"}</button>;
}
