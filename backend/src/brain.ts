// Rika's brain: one switch between Claude (cloud) and a local model in Ollama.
//
//   BRAIN = "claude" (default) or "ollama"
//
// Claude:  ANTHROPIC_API_KEY, CHAT_MODEL, REFLECT_MODEL
// Ollama:  OLLAMA_URL (default http://127.0.0.1:11434), OLLAMA_MODEL (e.g. "gemma3:12b"),
//          OLLAMA_REFLECT_MODEL (optional, defaults to OLLAMA_MODEL),
//          OLLAMA_NUM_CTX (context size in tokens, default 8192)
import Anthropic from "@anthropic-ai/sdk";

export interface BrainEnv {
  BRAIN?: string;
  ANTHROPIC_API_KEY?: string;
  CHAT_MODEL?: string;
  REFLECT_MODEL?: string;
  OLLAMA_URL?: string;
  OLLAMA_MODEL?: string;
  OLLAMA_REFLECT_MODEL?: string;
  OLLAMA_NUM_CTX?: string;
}

export type Turn = { role: "user" | "assistant"; content: string };
export type SystemBlock = { type: "text"; text: string; cache_control?: { type: "ephemeral" } };

export interface BrainRequest {
  task: "chat" | "reflect";
  system: SystemBlock[];
  messages: Turn[];
  /** Ask for a JSON object back (used for memory summaries). */
  json?: boolean;
}

/** `text` is the model's reply; `refused` means the model declined to answer. */
export interface BrainReply {
  text: string;
  refused: boolean;
}

/** Thrown when the model is busy or unreachable; the server answers 429 or 502. */
export class BrainError extends Error {
  readonly kind: "rate_limited" | "upstream";
  readonly status?: number;
  constructor(message: string, kind: "rate_limited" | "upstream", status?: number) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

export function brainKind(env: BrainEnv): "claude" | "ollama" {
  return (env.BRAIN ?? "").trim().toLowerCase() === "ollama" ? "ollama" : "claude";
}

export async function think(env: BrainEnv, req: BrainRequest): Promise<BrainReply> {
  return brainKind(env) === "ollama" ? ollama(env, req) : claude(env, req);
}

// ---- Claude ----

async function claude(env: BrainEnv, req: BrainRequest): Promise<BrainReply> {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  try {
    const response = await client.beta.messages.create({
      model: (req.task === "chat" ? env.CHAT_MODEL : env.REFLECT_MODEL) || "claude-haiku-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: req.system,
      messages: req.messages,
    });
    if (response.stop_reason === "refusal") return { text: "", refused: true };
    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
    return { text, refused: false };
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) throw new BrainError("rate limited", "rate_limited");
    if (err instanceof Anthropic.APIError) throw new BrainError(err.message, "upstream", err.status);
    throw err;
  }
}

// ---- Ollama (local) ----

/** The request body for Ollama's /api/chat, kept separate so it can be tested without a network. */
export function ollamaRequest(env: BrainEnv, req: BrainRequest) {
  const model = (req.task === "reflect" && env.OLLAMA_REFLECT_MODEL) || env.OLLAMA_MODEL || "gemma3:12b";
  const numCtx = Number.parseInt(env.OLLAMA_NUM_CTX ?? "", 10);
  return {
    model,
    stream: false,
    // Small local models keep the conversation coherent with one system message.
    messages: [{ role: "system", content: req.system.map((b) => b.text).join("\n\n") }, ...req.messages],
    ...(req.json ? { format: "json" } : {}),
    options: { num_ctx: Number.isFinite(numCtx) && numCtx > 0 ? numCtx : 8192 },
    keep_alive: "30m",
  };
}

/** Removes a reasoning section some local models (e.g. Qwen3) put before the answer. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^[\s\S]*<\/think>/i, "").trim();
}

async function ollama(env: BrainEnv, req: BrainRequest): Promise<BrainReply> {
  const base = (env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/+$/, "");
  let res: Response;
  try {
    res = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(ollamaRequest(env, req)),
    });
  } catch (err) {
    throw new BrainError(`Ollama is not reachable at ${base}: ${String(err)}`, "upstream");
  }
  if (!res.ok) throw new BrainError(`Ollama answered ${res.status}: ${await res.text()}`, "upstream", res.status);
  const body = (await res.json()) as { message?: { content?: string } };
  return { text: stripThinking(body.message?.content ?? ""), refused: false };
}
