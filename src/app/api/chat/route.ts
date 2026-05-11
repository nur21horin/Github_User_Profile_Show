import { GoogleGenerativeAI } from "@google/generative-ai";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

const MOCK_REPLY =
  "This is a **mock response** because `GEMINI_API_KEY` is not set. Add your Google AI Studio key to `.env.local` as `GEMINI_API_KEY`, then restart the dev server.\n\nTry questions like “Explain React hooks” or “What is Next.js?” once configured.";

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

function toGeminiHistory(messages: ChatMessage[]) {
  const history: { role: "user" | "model"; parts: { text: string }[] }[] = [];
  for (let i = 0; i < messages.length - 1; i++) {
    const m = messages[i];
    if (m.role === "user") history.push({ role: "user", parts: [{ text: m.content }] });
    else if (m.role === "assistant") history.push({ role: "model", parts: [{ text: m.content }] });
  }
  return history;
}

function textStreamFromGeminiStream(stream: AsyncIterable<{ text: () => string }>) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of stream) {
          const text = chunk.text();
          if (text) controller.enqueue(encoder.encode(text));
        }
      } catch (e) {
        controller.enqueue(encoder.encode(`\n\n_Error: ${e instanceof Error ? e.message : "Gemini stream failed"}_`));
      } finally {
        controller.close();
      }
    },
  });
}

export async function POST(req: Request) {
  const body = (await req.json()) as { messages?: ChatMessage[] };
  const raw = body.messages?.filter((m) => m.content && (m.role === "user" || m.role === "assistant")) ?? [];

  if (!raw.length) {
    return new Response(JSON.stringify({ error: "messages required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const last = raw[raw.length - 1];
  if (last.role !== "user") {
    return new Response(JSON.stringify({ error: "last message must be from user" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) {
    return new Response(mockStream(last.content), {
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: process.env.GEMINI_MODEL ?? "gemini-2.0-flash",
    systemInstruction:
      "You are a concise, accurate coding and general assistant. Use markdown for code blocks when helpful.",
  });

  const history = toGeminiHistory(raw);
  const chat = model.startChat({ history });
  const result = await chat.sendMessageStream(last.content);

  return new Response(textStreamFromGeminiStream(result.stream), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
