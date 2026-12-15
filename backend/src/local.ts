// Rika's server on your own PC. Same API as the Cloudflare Worker, but the
// brain is a local model in Ollama (or Claude, if you flip the provider).
//
//   npm run local            (needs Node 22.6 or newer)
//
// Settings live in backend/nipa.config.json, created on first run.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { claudeBrain, ollamaBrain, type Brain } from "./brain.ts";
import { loadConfig, type LocalConfig } from "./config.ts";
import { handle, type HandlerOptions } from "./handler.ts";
import { createRoom } from "./room.ts";
import { roomRoutes } from "./roompage.ts";
import { TEST_PAGE } from "./testpage.ts";

const MAX_BODY = 1_000_000; // 1 MB is far more than any memory + history

export function makeBrain(c: LocalConfig): Brain {
  if (c.provider === "claude") {
    if (!c.claude.apiKey) throw new Error('provider is "claude" but claude.apiKey is empty (or set ANTHROPIC_API_KEY)');
    return claudeBrain(c.claude);
  }
  return ollamaBrain(c.ollama);
}

async function readBody(req: IncomingMessage): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

export function startServer(c: LocalConfig, brain: Brain, log: (m: string) => void = (m) => console.log(m), memoryPath?: string) {
  const opts: HandlerOptions = {
    brain,
    appToken: c.appToken,
    maxHistory: c.maxHistory,
    log,
    extraGet: { ...roomRoutes(), "/": () => new Response(TEST_PAGE, { headers: { "content-type": "text/html; charset=utf-8" } }) },
  };
  const room = createRoom(opts, memoryPath);
  opts.extraPost = room.routes;
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const started = Date.now();
    try {
      const body = req.method === "POST" ? await readBody(req) : undefined;
      if (body === null) {
        res.writeHead(413, { "content-type": "application/json" }).end('{"error":"too large"}');
        return;
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
      const request = new Request(`http://${c.host}:${c.port}${req.url ?? "/"}`, { method: req.method, headers, body: body ? new Uint8Array(body) : undefined });
      const response = await handle(request, opts);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      if (req.method === "POST") log(`${req.method} ${req.url} ${response.status} ${Date.now() - started}ms`);
    } catch (err) {
      log(`request failed: ${(err as Error)?.stack ?? err}`);
      if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
      res.end('{"error":"server"}');
    }
  });
  server.on("close", room.close);
  server.listen(c.port, c.host);
  return server;
}

// Run directly (not when imported by tests).
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const configPath = process.env.NIPA_CONFIG ?? resolve(dirname(fileURLToPath(import.meta.url)), "..", "nipa.config.json");
  const { config, created } = loadConfig(configPath);
  const brain = makeBrain(config);
  const memoryPath = process.env.NIPA_MEMORY ?? resolve(dirname(configPath), "rika-memory.json");
  const server = startServer(config, brain, undefined, memoryPath);
  server.on("listening", async () => {
    const url = `http://${config.host}:${config.port}`;
    console.log(`Rika's server is listening on ${url}`);
    console.log(`Brain: ${brain.provider} (${brain.model})`);
    console.log(`Config: ${configPath}${created ? " (just created, with a new app token)" : ""}`);
    // Only shown once, so it doesn't sit in logs. It's always in the config file.
    if (created) console.log(`App token: ${config.appToken}`);
    console.log(`Her memory: ${memoryPath}`);
    console.log(`Visit her in a browser: ${url}/room`);
    console.log("To connect the phone app, run: npm run pair");
    const h = await brain.health();
    console.log(h.ready ? "Rika is awake. Nipah~!" : `Not ready yet: ${h.detail}`);
  });
  server.on("error", (err) => {
    console.error(`Couldn't start: ${err.message}`);
    process.exit(1);
  });
}
