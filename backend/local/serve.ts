// Runs Rika's server on your own PC, with a local model in Ollama as her brain.
//
//   cd backend && npm install && npm run local
//
// Settings live in backend/local/rika.env (created on first run, never committed).
// It listens only on this PC (127.0.0.1); `tailscale serve` makes it reachable from
// your phone over your private Tailscale network. See backend/local/README.md.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import worker, { type Env } from "../src/index.ts";

const CONFIG = fileURLToPath(new URL("./rika.env", import.meta.url));

const TEMPLATE = (token: string) => `# Rika's local server settings. Edit, then restart the server.

# Which brain: "ollama" (local model on this PC) or "claude" (needs ANTHROPIC_API_KEY).
BRAIN=ollama

# The local model. For a 12 GB card: gemma3:12b, or qwen3:14b as an alternative.
# Download it first with: ollama pull gemma3:12b
OLLAMA_MODEL=gemma3:12b
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_NUM_CTX=8192

# Past chat turns sent with each message (fewer = faster on a home GPU).
HISTORY_TURNS=12

# The password the phone app sends. Use the same value as NIPA_TOKEN when building the app.
APP_TOKEN=${token}

# Where the server listens. Keep 127.0.0.1 and use \`tailscale serve\` to reach it from the phone.
HOST=127.0.0.1
PORT=8787
`;

/** Reads KEY=value lines; ignores blanks and # comments. Exported for tests. */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return out;
}

function loadConfig(): Record<string, string> {
  if (!existsSync(CONFIG)) {
    writeFileSync(CONFIG, TEMPLATE(randomBytes(24).toString("hex")), { mode: 0o600 });
    console.log(`Created ${CONFIG} with a new APP_TOKEN.`);
  }
  // Real environment variables win over the file, so a one-off change needs no edit.
  const fromFile = parseEnvFile(readFileSync(CONFIG, "utf8"));
  const merged: Record<string, string> = { ...fromFile };
  for (const key of Object.keys(fromFile)) if (process.env[key]) merged[key] = process.env[key]!;
  for (const key of ["ANTHROPIC_API_KEY", "TTS_PROVIDER", "TTS_API_KEY", "TTS_VOICE"]) {
    if (process.env[key]) merged[key] = process.env[key]!;
  }
  return merged;
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new Error("request too large");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

async function handle(env: Env, req: IncomingMessage, res: ServerResponse) {
  const started = Date.now();
  let status = 500;
  try {
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    const request = new Request(`http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`, {
      method: req.method,
      headers,
      body: body ? new Uint8Array(body) : undefined,
    });
    const response = await worker.fetch(request, env);
    status = response.status;
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "server" }));
  } finally {
    console.log(`${new Date().toLocaleTimeString()} ${req.method} ${req.url} ${status} ${Date.now() - started}ms`);
  }
}

/** Warns early if Ollama is not running or the model has not been downloaded. */
async function checkOllama(env: Env) {
  const base = (env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const model = env.OLLAMA_MODEL || "gemma3:12b";
  try {
    const res = await fetch(`${base}/api/tags`);
    const tags = (await res.json()) as { models?: { name: string }[] };
    const names = (tags.models ?? []).map((m) => m.name);
    const have = names.some((n) => n === model || n === `${model}:latest`);
    console.log(have ? `Ollama is running and has ${model}.` : `Ollama is running but ${model} is missing. Run: ollama pull ${model}`);
  } catch {
    console.log(`Ollama is not answering at ${base}. Install it from https://ollama.com and make sure it is running.`);
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const config = loadConfig();
  const env = config as unknown as Env;
  const host = config.HOST || "127.0.0.1";
  const port = Number.parseInt(config.PORT || "8787", 10);
  createServer((req, res) => void handle(env, req, res)).listen(port, host, () => {
    console.log(`Rika's server is listening on http://${host}:${port} (brain: ${env.BRAIN || "claude"}).`);
    console.log(`App password (NIPA_TOKEN) is in ${CONFIG}.`);
    if ((env.BRAIN || "").toLowerCase() === "ollama") void checkOllama(env);
  });
}
