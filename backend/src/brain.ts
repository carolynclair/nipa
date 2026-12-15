// The "model provider switch": Rika's brain is either Claude (cloud) or a
// local model running in Ollama. Everything else in the server (character
// sheet, memory, reply parsing) is shared and doesn't care which one answers.
import Anthropic from "@anthropic-ai/sdk";
import { LOCAL_STYLE_NOTES } from "./character.ts";

export type Turn = { role: "user" | "assistant"; content: string };
export type SystemBlock = { type: "text"; text: string; cache_control?: { type: "ephemeral" } };

export interface BrainRequest {
  kind: "chat" | "reflect";
  system: SystemBlock[];
  messages: Turn[];
  /** For reflect: a JSON schema the reply must follow (used by Ollama). */
  schema?: object;
}

export interface BrainHealth {
  ready: boolean;
  detail?: string;
}

export interface Brain {
  provider: "claude" | "ollama";
  model: string;
  complete(req: BrainRequest): Promise<{ text: string; refused: boolean }>;
  health(): Promise<BrainHealth>;
}

/** A failure the HTTP layer turns into a status code the app understands. */
export class BrainError extends Error {
  readonly kind: "rate_limited" | "upstream" | "asleep";
  readonly status?: number;
  constructor(kind: BrainError["kind"], message: string, status?: number) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

// ---- Claude ----

export interface ClaudeOptions {
  apiKey: string;
  chatModel: string;
  reflectModel: string;
}

export function claudeBrain(opts: ClaudeOptions): Brain {
  const client = new Anthropic({ apiKey: opts.apiKey });
  return {
    provider: "claude",
    model: opts.chatModel,
    async complete(req) {
      try {
        const response = await client.beta.messages.create({
          model: req.kind === "chat" ? opts.chatModel : opts.reflectModel,
          max_tokens: 16000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: { effort: "low" },
          system: req.system,
          messages: req.messages,
        });
        const text = response.content
          .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
          .map((b) => b.text)
          .join("")
          .trim();
        return { text, refused: response.stop_reason === "refusal" };
      } catch (err) {
        if (err instanceof Anthropic.RateLimitError) throw new BrainError("rate_limited", "rate limited", 429);
        if (err instanceof Anthropic.APIError) throw new BrainError("upstream", err.message, err.status);
        throw err;
      }
    },
    async health() {
      return opts.apiKey ? { ready: true } : { ready: false, detail: "no Claude API key set" };
    },
  };
}

// ---- Ollama (local) ----

export interface OllamaOptions {
  url: string; // e.g. http://127.0.0.1:11434
  model: string; // e.g. gemma3:12b
  reflectModel?: string; // defaults to model
  numCtx: number; // context window in tokens
  keepAlive: string; // how long Ollama keeps the model loaded, e.g. "30m"
  timeoutSeconds: number;
  think?: boolean; // set false for thinking models (qwen3) to skip the thinking step
  temperature?: number;
}

const THINK_RE = /<think>[\s\S]*?<\/think>/gi;

/** Joins the system blocks and adds the short style examples small models need. */
export function localSystemPrompt(system: SystemBlock[], kind: BrainRequest["kind"]): string {
  const parts = system.map((b) => b.text);
  if (kind === "chat") parts.splice(1, 0, LOCAL_STYLE_NOTES);
  return parts.join("\n\n");
}

export function ollamaBrain(opts: OllamaOptions, fetchImpl: typeof fetch = fetch): Brain {
  const base = opts.url.replace(/\/+$/, "");
  return {
    provider: "ollama",
    model: opts.model,
    async complete(req) {
      const body: Record<string, unknown> = {
        model: req.kind === "chat" ? opts.model : opts.reflectModel || opts.model,
        stream: false,
        keep_alive: opts.keepAlive,
        options: { num_ctx: opts.numCtx, ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}) },
        messages: [{ role: "system", content: localSystemPrompt(req.system, req.kind) }, ...req.messages],
      };
      if (req.kind === "reflect") body.format = req.schema ?? "json";
      if (opts.think !== undefined) body.think = opts.think;

      let res: Response;
      try {
        res = await fetchImpl(`${base}/api/chat`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(opts.timeoutSeconds * 1000),
        });
      } catch (err) {
        if ((err as Error)?.name === "TimeoutError") throw new BrainError("upstream", "Ollama took too long to answer", 504);
        throw new BrainError("asleep", `can't reach Ollama at ${base}: ${(err as Error)?.message ?? err}`);
      }
      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        throw new BrainError("upstream", `Ollama answered ${res.status}: ${detail.slice(0, 300)}`, res.status);
      }
      const data = (await res.json()) as { message?: { content?: string } };
      const text = String(data?.message?.content ?? "").replace(THINK_RE, "").trim();
      return { text, refused: false };
    },
    async health() {
      try {
        const res = await fetchImpl(`${base}/api/tags`, { signal: AbortSignal.timeout(3000) });
        if (!res.ok) return { ready: false, detail: `Ollama answered ${res.status}` };
        const data = (await res.json()) as { models?: { name?: string; model?: string }[] };
        const names = (data.models ?? []).flatMap((m) => [m.name, m.model]).filter(Boolean) as string[];
        const has = (want: string) => names.some((n) => n === want || n === `${want}:latest`);
        const missing = [opts.model, opts.reflectModel].filter((m): m is string => !!m && !has(m));
        if (missing.length) return { ready: false, detail: `model not pulled yet: ${missing.join(", ")} (run: ollama pull ${missing[0]})` };
        return { ready: true };
      } catch {
        return { ready: false, detail: `can't reach Ollama at ${base}` };
      }
    },
  };
}
