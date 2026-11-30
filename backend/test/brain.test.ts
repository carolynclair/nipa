import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { brainKind, ollamaRequest, stripThinking } from "../src/brain.ts";
import worker from "../src/index.ts";
import { parseEnvFile } from "../local/serve.ts";

test("brainKind defaults to Claude and switches to Ollama by name", () => {
  assert.equal(brainKind({}), "claude");
  assert.equal(brainKind({ BRAIN: "claude" }), "claude");
  assert.equal(brainKind({ BRAIN: " Ollama " }), "ollama");
});

test("ollamaRequest joins the system blocks, sets context size and JSON mode", () => {
  const body = ollamaRequest(
    { OLLAMA_MODEL: "gemma3:12b", OLLAMA_NUM_CTX: "4096" },
    {
      task: "reflect",
      json: true,
      system: [
        { type: "text", text: "bible" },
        { type: "text", text: "memory" },
      ],
      messages: [{ role: "user", content: "hi" }],
    },
  );
  assert.equal(body.model, "gemma3:12b");
  assert.equal(body.stream, false);
  assert.equal(body.format, "json");
  assert.equal(body.options.num_ctx, 4096);
  assert.deepEqual(body.messages[0], { role: "system", content: "bible\n\nmemory" });
  assert.deepEqual(body.messages[1], { role: "user", content: "hi" });
});

test("ollamaRequest uses the reflect model only for memory summaries, and a sane default context", () => {
  const env = { OLLAMA_MODEL: "gemma3:12b", OLLAMA_REFLECT_MODEL: "qwen3:14b", OLLAMA_NUM_CTX: "nope" };
  const chat = ollamaRequest(env, { task: "chat", system: [], messages: [] });
  const reflect = ollamaRequest(env, { task: "reflect", system: [], messages: [] });
  assert.equal(chat.model, "gemma3:12b");
  assert.equal("format" in chat, false);
  assert.equal(chat.options.num_ctx, 8192);
  assert.equal(reflect.model, "qwen3:14b");
});

test("stripThinking removes a model's reasoning section", () => {
  assert.equal(stripThinking("<think>hmm</think>\nNipah~!"), "Nipah~!");
  assert.equal(stripThinking("dangling reasoning</think>Hello"), "Hello");
  assert.equal(stripThinking("Plain reply"), "Plain reply");
});

test("parseEnvFile reads settings and skips comments", () => {
  const env = parseEnvFile("# comment\nBRAIN=ollama\n\nAPP_TOKEN = \"abc\"\nbad line\n");
  assert.deepEqual(env, { BRAIN: "ollama", APP_TOKEN: "abc" });
});

test("with BRAIN=ollama, /chat and /reflect go to the local model", async () => {
  const seen: any[] = [];
  const fake = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const body = JSON.parse(raw);
    seen.push(body);
    const content = body.format === "json"
      ? JSON.stringify({ userName: "Gary", newFacts: ["Likes Linux"], concepts: [], interests: {}, episode: "We talked.", wonders: [] })
      : '<think>be cute</think>Nipah~! Hello! <state face="happy" gesture="wave" activity="waving"/>';
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ message: { role: "assistant", content } }));
  });
  await new Promise<void>((r) => fake.listen(0, "127.0.0.1", r));
  const { port } = fake.address() as AddressInfo;
  const env: any = { APP_TOKEN: "t", BRAIN: "ollama", OLLAMA_URL: `http://127.0.0.1:${port}`, OLLAMA_MODEL: "gemma3:12b", HISTORY_TURNS: "2" };
  const post = (path: string, body: unknown) =>
    worker.fetch(new Request(`http://x${path}`, { method: "POST", headers: { "x-app-token": "t" }, body: JSON.stringify(body) }), env);

  try {
    const history = [
      { role: "user", content: "one" },
      { role: "assistant", content: "two" },
      { role: "user", content: "three" },
      { role: "assistant", content: "four" },
    ];
    const chat: any = await (await post("/chat", { message: "hi", history, memory: {} })).json();
    assert.deepEqual(chat, { reply: "Nipah~! Hello!", face: "happy", gesture: "wave", activity: "waving" });
    // Two past turns plus the new message, after the system prompt.
    assert.equal(seen[0].messages.length, 4);
    assert.equal(seen[0].messages[1].content, "three");

    const reflection: any = await (await post("/reflect", { transcript: history, memory: {} })).json();
    assert.equal(reflection.userName, "Gary");
    assert.equal(seen[1].format, "json");

    const health: any = await (await worker.fetch(new Request("http://x/health"), env)).json();
    assert.deepEqual(health, { ok: true, brain: "ollama" });
  } finally {
    fake.close();
  }
});

test("when Ollama is down, /chat answers 502 instead of crashing", async () => {
  const env: any = { APP_TOKEN: "t", BRAIN: "ollama", OLLAMA_URL: "http://127.0.0.1:9" };
  const res = await worker.fetch(
    new Request("http://x/chat", { method: "POST", headers: { "x-app-token": "t" }, body: JSON.stringify({ message: "hi" }) }),
    env,
  );
  assert.equal(res.status, 502);
});
