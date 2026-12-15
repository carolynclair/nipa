// The HTTP API the phone talks to (/health, /chat, /reflect). Shared by the
// Cloudflare Worker (src/index.ts) and the local PC server (src/local.ts).
import { BrainError, type Brain, type Turn } from "./brain.ts";
import { buildSystem, emptyMemory, parseReflection, parseReply, REFLECT_SYSTEM, REFLECTION_SCHEMA, type Memory } from "./prompt.ts";

export interface HandlerOptions {
  brain: Brain;
  appToken: string;
  /** How many past chat turns to send to the model. */
  maxHistory: number;
  /** Optional extra GET routes (the local server's test page). */
  extraGet?: Record<string, () => Response>;
  /** Optional extra POST routes, behind the same token check (the local server's room). */
  extraPost?: Record<string, (body: any) => Promise<Response>>;
  log?: (msg: string) => void;
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export function cleanHistory(h: unknown, max: number): Turn[] {
  if (!Array.isArray(h)) return [];
  const turns = h
    .filter((t: any) => (t?.role === "user" || t?.role === "assistant") && typeof t?.content === "string" && t.content.trim())
    .map((t: any) => ({ role: t.role, content: String(t.content).slice(0, 4000) }) as Turn)
    .slice(-max);
  // Conversations must start with a user turn.
  while (turns.length && turns[0].role !== "user") turns.shift();
  return turns;
}

/** Constant-time-ish comparison so the token can't be guessed by timing. */
function sameToken(a: string | null, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function chat(o: HandlerOptions, body: any) {
  const memory: Memory = { ...emptyMemory(), ...(body?.memory ?? {}) };
  const history = cleanHistory(body?.history, o.maxHistory);
  const message = typeof body?.message === "string" ? body.message.trim().slice(0, 2000) : "";
  if (!message) return json({ error: "message is required" }, 400);

  const { text, refused } = await o.brain.complete({
    kind: "chat",
    system: buildSystem(memory, typeof body?.localTime === "string" ? body.localTime : undefined),
    messages: [...history, { role: "user", content: message }],
  });
  if (refused) {
    return json({ reply: "Mii... I don't think I should talk about that. Can we talk about something else?", face: "calm", activity: "fidgeting" });
  }
  return json(parseReply(text));
}

export async function reflect(o: HandlerOptions, body: any) {
  const memory: Memory = { ...emptyMemory(), ...(body?.memory ?? {}) };
  const transcript = cleanHistory(body?.transcript, 30);
  if (transcript.length === 0) return json(parseReflection(""));

  const known = memory.concepts.map((c) => `${c.name} (level ${c.level})`).join(", ") || "none";
  const convo = transcript.map((t) => `${t.role === "user" ? "User" : "Rika"}: ${t.content}`).join("\n");
  const { text, refused } = await o.brain.complete({
    kind: "reflect",
    system: [{ type: "text", text: REFLECT_SYSTEM }],
    schema: REFLECTION_SCHEMA,
    messages: [
      {
        role: "user",
        content: `Concepts Rika already knows: ${known}\nFacts already known: ${memory.facts.join("; ") || "none"}\n\nConversation:\n${convo}`,
      },
    ],
  });
  return json(parseReflection(refused ? "" : text));
}

export async function handle(request: Request, o: HandlerOptions): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET") {
    if (url.pathname === "/health") {
      // No token needed: the app polls this to know whether Rika is awake.
      const h = await o.brain.health();
      return json({ ok: true, ready: h.ready, provider: o.brain.provider, model: o.brain.model, ...(h.detail ? { detail: h.detail } : {}) });
    }
    const page = o.extraGet?.[url.pathname];
    if (page) return page();
    return json({ error: "not found" }, 404);
  }
  if (request.method !== "POST") return json({ error: "not found" }, 404);
  if (!sameToken(request.headers.get("x-app-token"), o.appToken)) return json({ error: "unauthorized" }, 401);

  // Lets the app's settings screen check the address and token together.
  if (url.pathname === "/ping") return json({ ok: true, provider: o.brain.provider, model: o.brain.model });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid JSON" }, 400);
  }
  try {
    if (url.pathname === "/chat") return await chat(o, body);
    if (url.pathname === "/reflect") return await reflect(o, body);
    const extra = o.extraPost?.[url.pathname];
    if (extra) return await extra(body);
    return json({ error: "not found" }, 404);
  } catch (err) {
    if (err instanceof BrainError) {
      o.log?.(`${url.pathname}: ${err.message}`);
      if (err.kind === "rate_limited") return json({ error: "rate_limited" }, 429);
      if (err.kind === "asleep") return json({ error: "asleep" }, 503);
      return json({ error: "upstream", status: err.status }, 502);
    }
    o.log?.(`${url.pathname}: ${(err as Error)?.stack ?? err}`);
    return json({ error: "server" }, 500);
  }
}
