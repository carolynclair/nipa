import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyReflection, daysTogether, newMemory, roomItems, toPrompt } from "../src/memory.ts";
import { createRoom } from "../src/room.ts";
import { handle } from "../src/handler.ts";
import type { Reflection } from "../src/prompt.ts";

const day = (n: number, h = 10) => new Date(2026, 10, 25 + n, h);
const learned = (r: Partial<Reflection>): Reflection => ({ userName: null, newFacts: [], concepts: [], interests: {}, episode: "", wonders: [], ...r });
const talk = (name: string, level: number) => learned({ concepts: [{ name, explanation: "x", level }] });

// The same cases as app/test/memory_test.dart.
test("a new concept starts at most at level 2, grows one level per talk, never shrinks", () => {
  const m = newMemory(day(1));
  for (const [level, want] of [[5, 2], [5, 3], [1, 3]]) {
    applyReflection(m, talk("PDF", level), day(1));
    assert.equal(m.concepts[0].level, want);
  }
  assert.equal(m.concepts.length, 1);
});

test("facts are de-duplicated and the name is remembered", () => {
  const m = newMemory();
  applyReflection(m, learned({ userName: "Lain", newFacts: ["Likes ramen", "likes ramen", " "] }));
  applyReflection(m, learned({}));
  assert.equal(m.userName, "Lain");
  assert.deepEqual(m.facts, ["Likes ramen"]);
});

test("the room grows from repeated interest over days, and each item is reported once", () => {
  const m = newMemory(day(1));
  for (let i = 0; i < 3; i++) assert.deepEqual(applyReflection(m, talk("pdf", 2), day(1)), []);
  assert.deepEqual(applyReflection(m, talk("pdf", 2), day(2)).map((i) => i.id), ["sticky_pdf"]);
  assert.deepEqual(applyReflection(m, talk("pdf", 3), day(2)), []);
  const pc = newMemory(day(1));
  const seen: string[] = [];
  for (let i = 1; i <= 14; i++) seen.push(...applyReflection(pc, talk("computer", 5), day(i)).map((x) => x.id));
  assert.deepEqual(seen, ["magazine_pc", "crt_pc", "modern_pc"]);
  for (const n of [1, 1, 2]) applyReflection(m, talk("arch", 2), day(n));
  assert.ok(roomItems(m, day(2)).some((i) => i.id === "note_arch"));
  assert.equal(daysTogether(m, day(3)), 3);
  assert.ok(roomItems(m, day(30)).some((i) => i.id === "lights"));
});

// A room with a fake brain and a clock we can move.
function setup(path = join(mkdtempSync(join(tmpdir(), "nipa-")), "memory.json")) {
  const t = { now: day(1), fail: false, reflections: 0, junk: false, system: "", messages: [] as any[], path };
  const open = () => {
    const opts: any = {
      appToken: "t".repeat(20), maxHistory: 4,
      brain: {
        provider: "fake", model: "fake", health: async () => ({ ready: true }),
        complete: async (q: any) => {
          if (q.kind === "chat") { t.system = q.system.map((b: any) => b.text).join("\n"); t.messages = q.messages; return { text: 'Mii~\n<state face="happy" activity="waving"/>', refused: false }; }
          if (t.fail) throw new Error("ollama went away");
          t.reflections++;
          return { text: t.junk ? "oops" : JSON.stringify(learned({ userName: "Lain", newFacts: ["Has a cat called Miso"], episode: "Lain told me about Miso!", wonders: ["Does Miso like fish?"] })), refused: false };
        },
      },
    };
    const room = createRoom(opts, path, () => t.now);
    opts.extraPost = room.routes;
    const post = async (p: string, body: unknown = {}, token = opts.appToken) => {
      const r = await handle(new Request("http://x" + p, { method: "POST", headers: { "x-app-token": token }, body: JSON.stringify(body) }), opts);
      return { status: r.status, ...(await r.json() as any) };
    };
    return { room, post };
  };
  return { t, open };
}

test("she remembers you after a restart, even if you left mid-talk", async () => {
  const { t, open } = setup();
  const a = open();
  assert.match((await a.post("/room/visit")).reply, /Who are you/);
  await a.post("/room/chat", { message: "I'm Lain, my cat is Miso" });
  assert.equal(t.reflections, 0);
  assert.equal(statSync(t.path).mode & 0o777, 0o600);
  a.room.close(); // server stops before she had time to think it over

  t.now = day(2);
  const b = open();
  const hi = await b.post("/room/visit");
  assert.equal(hi.reply, "Welcome back, Lain! Nipah~! I was thinking while you were gone... Does Miso like fish?");
  assert.equal(hi.days, 2);
  await b.post("/room/chat", { message: "yes!" });
  assert.match(t.system, /Their name is Lain/);
  assert.match(t.system, /Has a cat called Miso/);
  assert.match(t.system, /Lain told me about Miso!/);
  assert.match(t.system, /you greeted them and asked: "Does Miso like fish\?"/);
  b.room.close();
});

test("a refresh carries on the same talk instead of greeting again", async () => {
  const { t, open } = setup();
  const a = open();
  await a.post("/room/visit");
  await a.post("/room/chat", { message: "hello" });
  const again = await a.post("/room/visit");
  assert.equal(again.you, "hello");
  assert.equal(again.reply, "Mii~");
  await a.post("/room/chat", { message: "second" });
  assert.deepEqual(t.messages.map((m) => m.content), ["hello", "Mii~", "second"]);
  a.room.close();
});

test("she thinks it over every 4 messages, and nothing is lost if that fails", async () => {
  const { t, open } = setup();
  const a = open();
  t.fail = true;
  for (let i = 0; i < 20; i++) await a.post("/room/chat", { message: `m${i}` });
  assert.equal(await a.room.remember(), false);
  assert.equal(JSON.parse(readFileSync(t.path, "utf8")).turns.length, 40);
  t.fail = false;
  assert.equal(await a.room.remember(), true);
  assert.equal(t.reflections, 2); // 40 turns, 30 at a time
  const s = JSON.parse(readFileSync(t.path, "utf8"));
  assert.equal(s.turns.length, 4);
  assert.equal(s.reflected, 4);
  t.junk = true;
  await a.post("/room/chat", { message: "x" });
  assert.equal(await a.room.remember(), false); // unreadable output is retried, not swallowed
  a.room.close();
});

test("her memories need the token, and an unreadable file is kept", async () => {
  const { t, open } = setup();
  assert.equal((await open().post("/room/memories", {}, "wrong")).status, 401);
  writeFileSync(t.path, "{broken");
  const a = open();
  assert.equal((await a.post("/room/memories")).userName, null);
  assert.ok(!existsSync(t.path));
  assert.ok(readdirSync(join(t.path, "..")).some((f) => f.includes("unreadable")));
});

test("the prompt gets her room and days", () => {
  const p = toPrompt(newMemory(day(1)), day(3));
  assert.equal(p.daysTogether, 3);
  assert.deepEqual(p.roomItems, []);
});
