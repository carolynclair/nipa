// Rika's room on this PC: the server keeps her memory and the conversation in
// one private file, so she remembers across refreshes, browsers and restarts.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { Turn } from "./brain.ts";
import { chat, json, reflect, type HandlerOptions } from "./handler.ts";
import { announce, applyReflection, daysTogether, newMemory, roomItems, toPrompt, type StoredMemory } from "./memory.ts";
import type { ParsedReply, Reflection } from "./prompt.ts";

const VISIT_GAP = 30 * 60_000; // away longer than this and it's a new visit
const IDLE = 5 * 60_000; // quiet this long and she thinks the talk over
const REFLECT_EVERY = 4; // user messages, same as the app
const REFLECT_MAX_TURNS = 30; // what /reflect reads at once

interface State {
  memory: StoredMemory;
  turns: Turn[];
  /** How many of `turns` are already memories. The rest wait on disk until they are. */
  reflected: number;
  lastAt: number;
  /** Lines about new room items she hasn't said yet. */
  announce: string[];
}

export function createRoom(o: HandlerOptions, path?: string, clock: () => Date = () => new Date()) {
  const log = o.log ?? (() => {});
  const s = load();
  let running: Promise<boolean> | null = null;
  let timer: NodeJS.Timeout | undefined;
  let emptyResults = 0;

  function load(): State {
    const fresh: State = { memory: newMemory(clock()), turns: [], reflected: 0, lastAt: 0, announce: [] };
    if (!path || !existsSync(path)) return fresh;
    try {
      const raw = JSON.parse(readFileSync(path, "utf8"));
      return { ...fresh, ...raw, memory: { ...fresh.memory, ...raw.memory } };
    } catch (err) {
      const kept = `${path}.unreadable-${Date.now()}`;
      renameSync(path, kept); // never overwrite memories we couldn't read
      log(`Rika's memory file couldn't be read, so she starts fresh. The old one is kept at ${kept} (${(err as Error).message})`);
      return fresh;
    }
  }

  function save() {
    if (!path) return;
    // Write then rename, so a crash can't leave half a memory behind.
    writeFileSync(path + ".tmp", JSON.stringify(s, null, 2) + "\n", { mode: 0o600 });
    renameSync(path + ".tmp", path);
  }

  function reflectLater(ms = IDLE) {
    clearTimeout(timer);
    timer = setTimeout(() => void remember(), ms);
    timer.unref();
  }

  /** Turns waiting conversation into memories. False if it has to be retried. */
  function remember(): Promise<boolean> {
    running ??= rememberNow().finally(() => { running = null; });
    return running;
  }

  async function rememberNow(): Promise<boolean> {
    try {
      while (s.reflected < s.turns.length) {
        const end = Math.min(s.turns.length, s.reflected + REFLECT_MAX_TURNS);
        const r = (await (await reflect(o, { memory: toPrompt(s.memory, clock()), transcript: s.turns.slice(s.reflected, end) })).json()) as Reflection;
        // Unreadable model output comes back empty: try again before giving up on those turns.
        if (!r.episode && !r.newFacts.length && !r.concepts.length && ++emptyResults < 3) throw new Error("nothing came back from the model");
        emptyResults = 0;
        for (const item of applyReflection(s.memory, r, clock())) s.announce.push(announce(item));
        // Keep only as much remembered conversation as the model is sent.
        const drop = Math.max(0, end - o.maxHistory);
        s.turns.splice(0, drop);
        s.reflected = end - drop;
        save();
      }
      return true;
    } catch (err) {
      log(`remembering failed, will try again: ${(err as Error).message}`);
      reflectLater();
      return false;
    }
  }

  const view = () => ({ days: daysTogether(s.memory, clock()), items: roomItems(s.memory, clock()) });
  const stale = () => clock().getTime() - s.lastAt > VISIT_GAP;

  function greet(): ParsedReply {
    const m = s.memory;
    if (!m.episodes.length && !m.concepts.length) {
      m.justAsked = "Who are you?";
      return { reply: "Mii~? Oh! Hello! I'm Rika. Who are you?", face: "surprised", activity: "peeking at you" };
    }
    const hello = `Welcome back${m.userName ? `, ${m.userName}` : ""}! Nipah~!`;
    m.justAsked = m.wonders.shift() ?? null;
    return m.justAsked
      ? { reply: `${hello} I was thinking while you were gone... ${m.justAsked}`, face: "curious", activity: "full of questions" }
      : { reply: hello, face: "happy", activity: "waving at you" };
  }

  async function visit() {
    if (stale()) await remember(); // so she greets you knowing about last time
    if (stale() && s.reflected >= s.turns.length) {
      s.turns = [];
      s.reflected = 0;
      s.lastAt = clock().getTime();
      const hello = greet();
      save();
      return json({ ...hello, ...view(), announce: takeAnnounce() });
    }
    // A refresh in the middle of a talk: carry on where you were.
    const you = s.turns.at(-2)?.content;
    const reply = s.turns.at(-1)?.content ?? (s.memory.justAsked ? `Nipah~! ${s.memory.justAsked}` : "Nipah~! I'm right here.");
    return json({ reply, you, face: "calm", activity: "listening to you", ...view(), announce: takeAnnounce() });
  }

  function takeAnnounce(): string | undefined {
    const line = s.announce.shift();
    if (line) save();
    return line;
  }

  async function talk(body: any) {
    const now = clock();
    const message = typeof body?.message === "string" ? body.message.trim().slice(0, 2000) : "";
    const localTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const res = await chat(o, { memory: toPrompt(s.memory, now), history: s.turns, message, localTime });
    if (!res.ok) return res;
    const r = (await res.json()) as ParsedReply;
    s.turns.push({ role: "user", content: message }, { role: "assistant", content: r.reply });
    s.lastAt = clock().getTime();
    save();
    if ((s.turns.length - s.reflected) / 2 >= REFLECT_EVERY) void remember();
    else reflectLater();
    return json({ ...r, ...view(), announce: takeAnnounce() });
  }

  if (s.reflected < s.turns.length) reflectLater(60_000); // left over from before a restart

  return {
    remember,
    close: () => clearTimeout(timer),
    /** POST routes; all need the app token. */
    routes: {
      "/room/visit": visit,
      "/room/chat": talk,
      "/room/memories": async () =>
        json({
          userName: s.memory.userName,
          facts: s.memory.facts,
          concepts: [...s.memory.concepts].sort((a, b) => b.level - a.level),
          episodes: s.memory.episodes.slice(-10).reverse(),
          ...view(),
        }),
    } as Record<string, (body: any) => Promise<Response>>,
  };
}
