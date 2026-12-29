import Groq, { APIError } from "groq-sdk";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

const GROQ_SYSTEM_PROMPT =
  "You are a concise, accurate coding and general assistant. Use markdown for code blocks when helpful.";

function toGroqMessages(messages: ChatMessage[]) {
  const history: { role: "system" | "user" | "assistant"; content: string }[] = [
    { role: "system", content: GROQ_SYSTEM_PROMPT },
  ];
  for (const m of messages) {
    if (m.role === "user" || m.role === "assistant") history.push({ role: m.role, content: m.content });
  }
  return history;
}

function textStreamFromGroqStream(stream: AsyncIterable<{ choices: { delta: { content?: string | null } }[] }>) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of stream) {
          const text = chunk.choices[0]?.delta?.content ?? "";
          if (text) controller.enqueue(encoder.encode(text));
        }
      } catch (e) {
        controller.enqueue(encoder.encode(`\n\n_Error: ${e instanceof Error ? e.message : "Groq stream failed"}_`));
      } finally {
        controller.close();
      }
    },
  });
}

export async function POST(req: Request) {
  let body: { messages?: ChatMessage[] };
  try {
    body = (await req.json()) as { messages?: ChatMessage[] };
  } catch {
    return Response.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const raw =
    body.messages?.filter(
      (m) => typeof m.content === "string" && m.content.trim() && (m.role === "user" || m.role === "assistant"),
    ) ?? [];

  if (!raw.length) {
    return Response.json({ error: "messages required" }, { status: 400 });
  }

  const last = raw[raw.length - 1];
  if (last.role !== "user") {
    return Response.json({ error: "last message must be from user" }, { status: 400 });
  }

  const apiKey = (process.env.GROQ_API_KEY ?? process.env.GROQ_API)?.trim();
  if (!apiKey) {
    return Response.json(
      { error: "Groq is not configured. Set GROQ_API_KEY in the project-root .env.local file and restart the server." },
      { status: 503 },
    );
  }

  const groq = new Groq({ apiKey });
  const model = process.env.GROQ_MODEL ?? "llama-3.3-70b-versatile";

  try {
    const stream = await groq.chat.completions.create({
      model,
      messages: toGroqMessages(raw),
      stream: true,
    });

    return new Response(textStreamFromGroqStream(stream), {
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Groq request failed";
    const status = error instanceof APIError && error.status ? error.status : 502;
    console.error("Groq chat request failed:", message);
    return Response.json({ error: message }, { status });
  }
}