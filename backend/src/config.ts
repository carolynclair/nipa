// Config for the local PC server, kept in backend/nipa.config.json (not in git).
// Created with safe defaults and a fresh random token on first run.
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import type { OllamaOptions } from "./brain.ts";

export interface LocalConfig {
  provider: "ollama" | "claude";
  /** Keep this 127.0.0.1: Tailscale (`tailscale serve`) passes requests in. */
  host: string;
  port: number;
  appToken: string;
  /** The address the phone uses, for the pairing QR code. Empty: use the PC's Tailscale name. */
  publicUrl: string;
  maxHistory: number;
  ollama: OllamaOptions;
  claude: { apiKey: string; chatModel: string; reflectModel: string };
}

export function defaultConfig(): LocalConfig {
  return {
    provider: "ollama",
    host: "127.0.0.1",
    port: 8787,
    appToken: randomBytes(24).toString("hex"),
    publicUrl: "",
    maxHistory: 12,
    ollama: {
      url: "http://127.0.0.1:11434",
      model: "gemma3:12b",
      reflectModel: "",
      numCtx: 8192,
      keepAlive: "30m",
      timeoutSeconds: 90,
    },
    claude: { apiKey: "", chatModel: "claude-opus-5-5", reflectModel: "claude-haiku-5-5" },
  };
}

/** Fills in anything missing from an older or hand-edited config. */
export function mergeConfig(raw: any, base = defaultConfig()): LocalConfig {
  const c: LocalConfig = {
    ...base,
    ...raw,
    ollama: { ...base.ollama, ...(raw?.ollama ?? {}) },
    claude: { ...base.claude, ...(raw?.claude ?? {}) },
  };
  if (c.provider !== "ollama" && c.provider !== "claude") throw new Error(`provider must be "ollama" or "claude", got ${JSON.stringify(c.provider)}`);
  if (typeof c.appToken !== "string" || c.appToken.length < 16) throw new Error("appToken must be at least 16 characters");
  c.port = Number(c.port);
  c.maxHistory = Math.max(2, Math.min(60, Number(c.maxHistory) || 12));
  return c;
}

export function loadConfig(path: string, env: Record<string, string | undefined> = process.env): { config: LocalConfig; created: boolean } {
  let created = false;
  let raw: any = {};
  if (existsSync(path)) {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } else {
    raw = defaultConfig();
    writeFileSync(path, JSON.stringify(raw, null, 2) + "\n", { mode: 0o600 });
    try {
      chmodSync(path, 0o600);
    } catch {
      // not supported on this file system; fine
    }
    created = true;
  }
  const config = mergeConfig(raw);
  // Environment overrides, handy for quick tests without editing the file.
  if (env.NIPA_PROVIDER === "ollama" || env.NIPA_PROVIDER === "claude") config.provider = env.NIPA_PROVIDER;
  if (env.NIPA_MODEL) config.ollama.model = env.NIPA_MODEL;
  if (env.NIPA_PORT) config.port = Number(env.NIPA_PORT);
  if (env.ANTHROPIC_API_KEY && !config.claude.apiKey) config.claude.apiKey = env.ANTHROPIC_API_KEY;
  return { config, created };
}
