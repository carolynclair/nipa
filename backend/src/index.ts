import Anthropic from "@anthropic-ai/sdk";
import { tts, type TtsEnv } from "./tts.ts";
import { buildSystem, emptyMemory, parseReflection, parseReply, REFLECT_SYSTEM, type Memory } from "./prompt.ts";

export interface Env extends TtsEnv {
  ANTHROPIC_API_KEY: string;
  APP_TOKEN: string;
  CHAT_MODEL: string;
  REFLECT_MODEL: string;
}

type Turn = { role: "user" | "assistant"; content: string };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const MAX_HISTORY = 30;

function cleanHistory(h: unknown): Turn[] {
  if (!Array.isArray(h)) return [];
  const turns = h
    .filter((t: any) => (t?.role === "user" || t?.role === "assistant") && typeof t?.content === "string" && t.content.trim())
    .map((t: any) => ({ role: t.role, content: String(t.content).slice(0, 4000) }) as Turn)
    .slice(-MAX_HISTORY);
  // The API needs the conversation to start with a user turn.
  while (turns.length && turns[0].role !== "user") turns.shift();
  return turns;
}

function textOf(content: Anthropic.Beta.BetaContentBlock[]): string {
  return content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
}

async function chat(env: Env, body: any) {
  const memory: Memory = { ...emptyMemory(), ...(body?.memory ?? {}) };
  const history = cleanHistory(body?.history);
  const message = typeof body?.message === "string" ? body.message.trim().slice(0, 2000) : "";
  if (!message) return json({ error: "message is required" }, 400);

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const response = await client.beta.messages.create({
    model: env.CHAT_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low" },
    system: buildSystem(memory, typeof body?.localTime === "string" ? body.localTime : undefined),
    messages: [...history, { role: "user", content: message }],
  });

  if (response.stop_reason === "refusal") {
    return json({ reply: "Mii... I don't think I should talk about that. Can we talk about something else?", face: "calm", activity: "fidgeting" });
  }
  return json(parseReply(textOf(response.content)));
}

async function reflect(env: Env, body: any) {
  const memory: Memory = { ...emptyMemory(), ...(body?.memory ?? {}) };
  const transcript = cleanHistory(body?.transcript);
  if (transcript.length === 0) return json(parseReflection(""));

  const known = memory.concepts.map((c) => `${c.name} (level ${c.level})`).join(", ") || "none";
  const convo = transcript.map((t) => `${t.role === "user" ? "User" : "Rika"}: ${t.content}`).join("\n");
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const response = await client.beta.messages.create({
    model: env.REFLECT_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low" },
    system: REFLECT_SYSTEM,
    messages: [
      {
        role: "user",
        content: `Concepts Rika already knows: ${known}\nFacts already known: ${memory.facts.join("; ") || "none"}\n\nConversation:\n${convo}`,
      },
    ],
  });
  if (response.stop_reason === "refusal") return json(parseReflection(""));
  return json(parseReflection(textOf(response.content)));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return json({ ok: true });
    if (request.method !== "POST") return json({ error: "not found" }, 404);
    if (!env.APP_TOKEN || request.headers.get("x-app-token") !== env.APP_TOKEN) return json({ error: "unauthorized" }, 401);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: "invalid JSON" }, 400);
    }
    try {
      if (url.pathname === "/chat") return await chat(env, body);
      if (url.pathname === "/reflect") return await reflect(env, body);
      if (url.pathname === "/tts") return await tts(env, body);
      return json({ error: "not found" }, 404);
    } catch (err) {
      if (err instanceof Anthropic.RateLimitError) return json({ error: "rate_limited" }, 429);
      if (err instanceof Anthropic.APIError) return json({ error: "upstream", status: err.status }, 502);
      return json({ error: "server" }, 500);
    }
  },
};
