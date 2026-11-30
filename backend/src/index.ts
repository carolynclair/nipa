import { BrainError, brainKind, think, type BrainEnv, type Turn } from "./brain.ts";
import { tts, type TtsEnv } from "./tts.ts";
import { buildSystem, emptyMemory, parseReflection, parseReply, REFLECT_SYSTEM, type Memory } from "./prompt.ts";

export interface Env extends TtsEnv, BrainEnv {
  APP_TOKEN: string;
  /** How many past chat turns to send each time (default 30; 12 suits small local models). */
  HISTORY_TURNS?: string;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function historyLimit(env: Env): number {
  const n = Number.parseInt(env.HISTORY_TURNS ?? "", 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 60) : 30;
}

function cleanHistory(h: unknown, max = 30): Turn[] {
  if (!Array.isArray(h)) return [];
  const turns = h
    .filter((t: any) => (t?.role === "user" || t?.role === "assistant") && typeof t?.content === "string" && t.content.trim())
    .map((t: any) => ({ role: t.role, content: String(t.content).slice(0, 4000) }) as Turn)
    .slice(-max);
  // The API needs the conversation to start with a user turn.
  while (turns.length && turns[0].role !== "user") turns.shift();
  return turns;
}

async function chat(env: Env, body: any) {
  const memory: Memory = { ...emptyMemory(), ...(body?.memory ?? {}) };
  const history = cleanHistory(body?.history, historyLimit(env));
  const message = typeof body?.message === "string" ? body.message.trim().slice(0, 2000) : "";
  if (!message) return json({ error: "message is required" }, 400);

  const answer = await think(env, {
    task: "chat",
    system: buildSystem(memory, typeof body?.localTime === "string" ? body.localTime : undefined),
    messages: [...history, { role: "user", content: message }],
  });

  if (answer.refused) {
    return json({ reply: "Mii... I don't think I should talk about that. Can we talk about something else?", face: "calm", activity: "fidgeting" });
  }
  return json(parseReply(answer.text));
}

async function reflect(env: Env, body: any) {
  const memory: Memory = { ...emptyMemory(), ...(body?.memory ?? {}) };
  const transcript = cleanHistory(body?.transcript);
  if (transcript.length === 0) return json(parseReflection(""));

  const known = memory.concepts.map((c) => `${c.name} (level ${c.level})`).join(", ") || "none";
  const convo = transcript.map((t) => `${t.role === "user" ? "User" : "Rika"}: ${t.content}`).join("\n");
  const answer = await think(env, {
    task: "reflect",
    json: true,
    system: [{ type: "text", text: REFLECT_SYSTEM }],
    messages: [
      {
        role: "user",
        content: `Concepts Rika already knows: ${known}\nFacts already known: ${memory.facts.join("; ") || "none"}\n\nConversation:\n${convo}`,
      },
    ],
  });
  if (answer.refused) return json(parseReflection(""));
  return json(parseReflection(answer.text));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return json({ ok: true, brain: brainKind(env) });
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
      if (err instanceof BrainError) {
        console.error(err.message);
        return err.kind === "rate_limited" ? json({ error: "rate_limited" }, 429) : json({ error: "upstream", status: err.status }, 502);
      }
      console.error(err);
      return json({ error: "server" }, 500);
    }
  },
};
