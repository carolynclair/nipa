import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { ollamaBrain } from "../src/brain.ts";
import { defaultConfig, loadConfig, mergeConfig } from "../src/config.ts";
import { startServer } from "../src/local.ts";

// A fake Ollama that records what it was asked and answers like the real one.
const seen: any[] = [];
let reply = 'Rika: Mii~? A pee-dee-eff?\n<state face="curious" activity="tilting her head"/>';
const fakeOllama = createServer(async (req, res) => {
  if (req.url === "/api/tags") {
    res.end(JSON.stringify({ models: [{ name: "gemma3:12b", model: "gemma3:12b" }] }));
    return;
  }
  let body = "";
  for await (const c of req) body += c;
  const j = JSON.parse(body);
  seen.push(j);
  const content = j.format ? '{"userName":"Lain","newFacts":[],"concepts":[{"name":"PDF","explanation":"paper in the phone","level":2}],"interests":{"computers":0.8},"episode":"Lain taught me!","wonders":[]}' : reply;
  res.end(JSON.stringify({ message: { role: "assistant", content } }));
});

const listen = (s: Server) => new Promise<number>((ok) => s.listen(0, "127.0.0.1", () => ok((s.address() as AddressInfo).port)));
const ollamaPort = await listen(fakeOllama);

const config = mergeConfig({ ...defaultConfig(), port: 0, maxHistory: 4, ollama: { ...defaultConfig().ollama, url: `http://127.0.0.1:${ollamaPort}` } });
const rika = startServer(config, ollamaBrain(config.ollama), () => {});
await new Promise((ok) => rika.on("listening", ok));
const base = `http://127.0.0.1:${(rika.address() as AddressInfo).port}`;
after(() => {
  rika.close();
  fakeOllama.close();
});

const post = (path: string, body: unknown, token = config.appToken) =>
  fetch(base + path, { method: "POST", headers: { "content-type": "application/json", "x-app-token": token }, body: JSON.stringify(body) });

test("health says Rika is awake and names the model", async () => {
  const h = await (await fetch(base + "/health")).json();
  assert.deepEqual(h, { ok: true, ready: true, provider: "ollama", model: "gemma3:12b" });
});

test("chat goes to Ollama with the character sheet, examples, context size and trimmed history", async () => {
  const history = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `turn ${i}` }));
  const res = await post("/chat", { memory: { userName: "Lain" }, history, message: "what is a PDF?" });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { reply: "Mii~? A pee-dee-eff?", face: "curious", activity: "tilting her head" });
  const sent = seen.at(-1);
  assert.equal(sent.model, "gemma3:12b");
  assert.equal(sent.stream, false);
  assert.equal(sent.options.num_ctx, 8192);
  assert.equal(sent.format, undefined);
  assert.equal(sent.messages[0].role, "system");
  assert.match(sent.messages[0].content, /You are Rika/);
  assert.match(sent.messages[0].content, /Examples of how you reply/);
  assert.match(sent.messages[0].content, /Their name is Lain/);
  // 4 kept history turns + the new message, after the system prompt.
  assert.equal(sent.messages.length, 1 + 4 + 1);
  assert.equal(sent.messages.at(-1).content, "what is a PDF?");
});

test("thinking blocks from reasoning models are hidden", async () => {
  reply = '<think>The user asks...</think>Nipah~!\n<state face="happy" activity="waving"/>';
  const j: any = await (await post("/chat", { message: "hi" })).json();
  assert.equal(j.reply, "Nipah~!");
  assert.equal(j.face, "happy");
});

test("reflect forces the memory JSON shape and parses it", async () => {
  const res = await post("/reflect", { transcript: [{ role: "user", content: "a PDF is a document" }, { role: "assistant", content: "Mii~" }] });
  const j: any = await res.json();
  assert.equal(j.userName, "Lain");
  assert.equal(j.concepts[0].name, "pdf");
  const sent = seen.at(-1);
  assert.equal(typeof sent.format, "object");
  assert.ok(sent.format.required.includes("concepts"));
  assert.doesNotMatch(sent.messages[0].content, /Examples of how you reply/);
});

test("ping checks the token for the app's settings screen", async () => {
  assert.equal((await post("/ping", {})).status, 200);
  assert.equal((await post("/ping", {}, "wrong")).status, 401);
});

test("requests without the right token are refused", async () => {
  assert.equal((await post("/chat", { message: "hi" }, "wrong")).status, 401);
  assert.equal((await post("/chat", { message: "hi" }, "")).status, 401);
});

test("the browser test page is served", async () => {
  const res = await fetch(base + "/");
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Rika test chat/);
});

test("when Ollama is off, chat says asleep and health says not ready", async () => {
  const brain = ollamaBrain({ ...config.ollama, url: "http://127.0.0.1:9" });
  const off = startServer({ ...config, port: 0 }, brain, () => {});
  await new Promise((ok) => off.on("listening", ok));
  const offBase = `http://127.0.0.1:${(off.address() as AddressInfo).port}`;
  const res = await fetch(offBase + "/chat", { method: "POST", headers: { "x-app-token": config.appToken }, body: '{"message":"hi"}' });
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: "asleep" });
  const h: any = await (await fetch(offBase + "/health")).json();
  assert.equal(h.ready, false);
  off.close();
});

test("health reports a model that hasn't been pulled", async () => {
  const h = await ollamaBrain({ ...config.ollama, model: "qwen3:14b" }).health();
  assert.equal(h.ready, false);
  assert.match(h.detail!, /ollama pull qwen3:14b/);
});

test("first run creates a private config with a random token; later runs keep it", () => {
  const path = join(mkdtempSync(join(tmpdir(), "nipa-")), "nipa.config.json");
  const a = loadConfig(path, {});
  assert.equal(a.created, true);
  assert.equal(a.config.host, "127.0.0.1");
  assert.match(a.config.appToken, /^[0-9a-f]{48}$/);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const b = loadConfig(path, { NIPA_MODEL: "qwen3:14b" });
  assert.equal(b.created, false);
  assert.equal(b.config.appToken, a.config.appToken);
  assert.equal(b.config.ollama.model, "qwen3:14b");
  assert.equal(JSON.parse(readFileSync(path, "utf8")).ollama.model, "gemma3:12b");
});

test("a partial config is filled in, and bad values are rejected", () => {
  const dir = mkdtempSync(join(tmpdir(), "nipa-"));
  const path = join(dir, "nipa.config.json");
  writeFileSync(path, JSON.stringify({ appToken: "x".repeat(20), ollama: { model: "qwen3:14b", think: false } }));
  const { config: c } = loadConfig(path, {});
  assert.equal(c.provider, "ollama");
  assert.equal(c.ollama.model, "qwen3:14b");
  assert.equal(c.ollama.think, false);
  assert.equal(c.ollama.numCtx, 8192);
  assert.throws(() => mergeConfig({ provider: "gpt" }), /provider/);
  assert.throws(() => mergeConfig({ appToken: "short" }), /appToken/);
});

test("the pairing QR link carries the address and token, and the Tailscale name is found", async () => {
  const { pairingLink, tailscaleUrl } = await import("../src/pair.ts");
  assert.equal(pairingLink("https://pc.tail.ts.net/", "a b"), "nipa://pair?url=https%3A%2F%2Fpc.tail.ts.net&token=a%20b");
  assert.equal(tailscaleUrl(() => JSON.stringify({ Self: { DNSName: "my-pc.tail1234.ts.net." } })), "https://my-pc.tail1234.ts.net");
  assert.equal(tailscaleUrl(() => { throw new Error("no tailscale"); }), null);
});
