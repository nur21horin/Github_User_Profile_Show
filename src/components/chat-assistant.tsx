"use client";

import { motion } from "framer-motion";
import { useCallback, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";

type Role = "user" | "assistant";
type Msg = { id: string; role: Role; content: string };

const EXAMPLES = ["Explain React hooks", "What is Next.js?", "Fix my JavaScript code: const x = ;"];

export function ChatAssistant() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const scrollDown = useCallback(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const userMsg: Msg = { id: crypto.randomUUID(), role: "user", content: trimmed };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");
    setSending(true);

    const apiMessages = nextHistory.map((m) => ({ role: m.role, content: m.content }));

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: apiMessages }),
      });

      if (!res.ok || !res.body) {
        const errText = await res.text();
        setMessages((m) => [
          ...m,
          { id: crypto.randomUUID(), role: "assistant", content: `Could not get a reply (${res.status}): ${errText}` },
        ]);
        return;
      }

      const assistantId = crypto.randomUUID();
      setMessages((m) => [...m, { id: assistantId, role: "assistant", content: "" }]);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const streamText = { value: "" };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        streamText.value = streamText.value + decoder.decode(value, { stream: true });
        const snapshot = streamText.value;
        setMessages((m) => {
          const copy = [...m];
          const idx = copy.findIndex((x) => x.id === assistantId);
          if (idx !== -1) copy[idx] = { ...copy[idx], content: snapshot };
          return copy;
        });
        scrollDown();
      }
    } catch {
      setMessages((m) => [...m, { id: crypto.randomUUID(), role: "assistant", content: "Network error — try again." }]);
    } finally {
      setSending(false);
      scrollDown();
    }
  }

  return (
    <div className="flex h-full min-h-[420px] flex-col rounded-2xl border border-zinc-200/80 bg-white/90 shadow-sm dark:border-zinc-800 dark:bg-zinc-950/70">
      <div className="border-b border-zinc-200/80 px-5 py-4 dark:border-zinc-800">
        <h2 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">AI assistant</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Ask coding or general questions. Powered by Google Gemini when{" "}
          <code className="rounded bg-zinc-100 px-1 dark:bg-zinc-800">GEMINI_API_KEY</code> is set in{" "}
          <code className="rounded bg-zinc-100 px-1 dark:bg-zinc-800">.env.local</code>; otherwise a local mock stream runs.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              disabled={sending}
              onClick={() => void send(ex)}
              className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-medium text-zinc-700 transition hover:bg-white disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {ex}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {messages.length === 0 && (
          <p className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50/80 px-4 py-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400">
            Start a conversation. Your history stays in this tab until you refresh.
          </p>
        )}
        {messages.map((m) => (
          <motion.div
            key={m.id}
            layout
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm ${
                m.role === "user"
                  ? "bg-sky-600 text-white dark:bg-sky-500"
                  : "border border-zinc-200/80 bg-zinc-50 text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-100"
              }`}
            >
              {m.role === "assistant" ? (
                <div className="prose prose-sm prose-zinc max-w-none dark:prose-invert prose-p:my-2 prose-pre:my-2 prose-pre:bg-zinc-900 prose-pre:text-zinc-100 dark:prose-pre:bg-zinc-950">
                  <ReactMarkdown>{m.content || "…"}</ReactMarkdown>
                </div>
              ) : (
                <p className="whitespace-pre-wrap">{m.content}</p>
              )}
            </div>
          </motion.div>
        ))}
        <div ref={bottomRef} />
      </div>

      <form
        className="border-t border-zinc-200/80 p-4 dark:border-zinc-800"
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
      >
        <div className="flex gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={2}
            placeholder="Message…"
            disabled={sending}
            className="min-h-[48px] w-full resize-none rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 outline-none ring-sky-500/30 placeholder:text-zinc-400 focus:ring-2 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="self-end rounded-xl bg-zinc-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
          >
            Send
          </button>
        </div>
      </form>
    </div>
  );
}
