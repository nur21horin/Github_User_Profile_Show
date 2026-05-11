import OpenAI from "openai";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

const MOCK_REPLY =
  "This is a **mock response** because `OPENAI_API_KEY` is not set. Add your key in `.env.local` to enable live answers from OpenAI.\n\nYou asked something like a coding assistant would answer — try questions such as “Explain React hooks” or “What is Next.js?” once the API key is configured.";

function encodeStream(chunks: string[]) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      for (const part of chunks) {
        controller.enqueue(encoder.encode(part));
        await new Promise((r) => setTimeout(r, 18));
      }
      controller.close();
    },
  });
}

function mockStream(userText: string) {
  const chunks = (MOCK_REPLY + `\n\n_(Echo: ${userText.slice(0, 120)}${userText.length > 120 ? "…" : ""})_`).split(" ");
  return encodeStream(chunks.map((w, i) => (i === 0 ? w : " " + w)));
}

export async function POST(req: Request) {
  const body = (await req.json()) as { messages?: ChatMessage[] };
  const messages = body.messages?.filter((m) => m.role && m.content) ?? [];

  if (!messages.length) {
    return new Response(JSON.stringify({ error: "messages required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    return new Response(mockStream(lastUser?.content ?? ""), {
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const openai = new OpenAI({ apiKey });
  const stream = await openai.chat.completions.create({
    model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
    messages: [
      {
        role: "system",
        content:
          "You are a concise, accurate coding and general assistant. Use markdown for code blocks when helpful.",
      },
      ...messages,
    ],
    stream: true,
  });

  const encoder = new TextEncoder();
  const readable = new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of stream) {
          const text = chunk.choices[0]?.delta?.content ?? "";
          if (text) controller.enqueue(encoder.encode(text));
        }
      } catch (e) {
        controller.enqueue(encoder.encode(`\n\n_Error: ${e instanceof Error ? e.message : "stream failed"}_`));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(readable, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
