// What Rika remembers on this PC. The rules match the phone app's
// (app/lib/memory.dart); change them in both places.
import type { Memory as PromptMemory, Reflection } from "./prompt.ts";

export interface StoredConcept {
  name: string;
  explanation: string;
  level: number; // 0-5
  talks: number; // how many conversations it came up in
  days: number; // on how many different days
  firstSeen: string;
  lastSeen: string;
}
export interface StoredMemory {
  userName: string | null;
  firstMet: string;
  concepts: StoredConcept[];
  facts: string[];
  episodes: { summary: string; at: string }[];
  interests: Record<string, number>;
  wonders: string[];
  justAsked: string | null; // the question she opened this visit with
}
export interface RoomItem {
  id: string;
  description: string; // how Rika sees it, sent to the model
}

const MAX_EPISODES = 60, MAX_WONDERS = 5, MAX_FACTS = 80;

export const newMemory = (now = new Date()): StoredMemory => ({
  userName: null, firstMet: now.toISOString(), concepts: [], facts: [], episodes: [], interests: {}, wonders: [], justAsked: null,
});

/** A day number in local time, so "different days" means the user's days. */
const dayOf = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
export const daysTogether = (m: StoredMemory, now = new Date()) => Math.max(1, dayOf(now) - dayOf(new Date(m.firstMet)) + 1);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Merges what she learned from one conversation; returns newly unlocked room items. */
export function applyReflection(m: StoredMemory, r: Reflection, now = new Date()): RoomItem[] {
  const before = new Set(roomItems(m, now).map((i) => i.id));
  const at = now.toISOString();
  if (r.userName?.trim()) m.userName = r.userName.trim();

  for (const f of r.newFacts) {
    const clean = f.trim();
    if (clean && !m.facts.some((x) => same(x, clean))) m.facts.push(clean);
  }
  m.facts = m.facts.slice(-MAX_FACTS);

  for (const c of r.concepts) {
    const name = c.name.trim().toLowerCase();
    if (!name) continue;
    const known = m.concepts.find((x) => x.name === name);
    if (!known) {
      // A brand new idea never starts above level 2.
      m.concepts.push({ name, explanation: c.explanation, level: Math.max(1, Math.min(2, c.level)), talks: 1, days: 1, firstSeen: at, lastSeen: at });
      continue;
    }
    // Understanding grows at most one level per conversation and never shrinks.
    known.level = Math.min(5, Math.max(known.level, Math.min(c.level, known.level + 1)));
    if (c.explanation.trim()) known.explanation = c.explanation;
    if (dayOf(new Date(known.lastSeen)) !== dayOf(now)) known.days++;
    known.talks++;
    known.lastSeen = at;
  }

  // Interests fade a little and are boosted by what came up this time.
  for (const k of Object.keys(m.interests)) m.interests[k] *= 0.95;
  for (const [k, v] of Object.entries(r.interests)) {
    const key = k.toLowerCase();
    m.interests[key] = Math.min(1, (m.interests[key] ?? 0) * 0.8 + Math.max(0, Math.min(1, v)) * 0.5);
  }

  for (const w of r.wonders) if (w !== m.justAsked && !m.wonders.some((x) => same(x, w))) m.wonders.push(w);
  m.wonders = m.wonders.slice(-MAX_WONDERS);
  m.justAsked = null; // that conversation is now remembered

  if (r.episode.trim()) m.episodes.push({ summary: r.episode.trim(), at });
  m.episodes = m.episodes.slice(-MAX_EPISODES);
  return roomItems(m, now).filter((i) => !before.has(i.id));
}

const COMPUTER = ["computer", "pc", "laptop"];
const COVERED = [...COMPUTER, "pdf", "linux", "ramen", "cooking", "recipe", "music", "song"];

/** The room grows from topics that keep coming up on different days, not a single mention. */
export function roomItems(m: StoredMemory, now = new Date()): RoomItem[] {
  const earned = (names: string[], level: number, talks: number, days: number) =>
    m.concepts.some((c) => names.some((n) => c.name.includes(n)) && c.level >= level && c.talks >= talks && c.days >= days);
  const items: RoomItem[] = [];
  const add = (id: string, description: string) => items.push({ id, description });
  if (earned(COMPUTER, 2, 3, 2)) add("magazine_pc", "a colourful computer magazine you study from");
  if (earned(COMPUTER, 3, 6, 3)) add("crt_pc", "your very own old beige computer that hums, which you are so proud of");
  if (earned(COMPUTER, 5, 12, 7)) add("modern_pc", "your computer, all grown up into a modern one with a glowing screen");
  if (earned(["pdf"], 2, 3, 2)) add("sticky_pdf", "a note pinned up: 'PDF = paper that lives inside the phone!'");
  if (earned(["linux"], 2, 4, 2)) add("penguin", "a soft penguin plushie, named after Linux");
  if (earned(["ramen", "cooking", "recipe"], 2, 4, 2)) add("cookbook", "a cookbook open to a ramen page");
  if (earned(["music", "song"], 2, 4, 2)) add("cassette", "a cassette tape for listening to music together");
  if (daysTogether(m, now) >= 30) add("lights", "warm fairy lights you put up after a month together");
  const notes = m.concepts
    .filter((c) => c.level >= 2 && c.talks >= 3 && c.days >= 2 && !COVERED.some((k) => c.name.includes(k)))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const c of notes.slice(0, 5)) add(`note_${c.name}`, `a note pinned up that you wrote about '${c.name}'`);
  return items;
}

const ANNOUNCE: Record<string, string> = {
  magazine_pc: "Nipah~! Look, I got a computer magazine! Now I can study computers like you do!",
  crt_pc: "Nipaaa~! I have a computer too now! It hums a little... is that normal?",
  modern_pc: "Mii~! My computer grew up! It glows just like yours now!",
  sticky_pdf: "I wrote a note so I won't forget: a PDF is paper that lives in the phone!",
  penguin: "Look, look! A penguin friend! I named him after your Linux~",
  cookbook: "I found a cookbook with ramen in it! Will you teach me to cook someday?",
  cassette: "I got a cassette tape! Let's listen to music together, nipah~",
  lights: "We've been together a whole month... so I put up little lights. ♡",
};
/** What Rika says when an item appears. */
export const announce = (i: RoomItem) =>
  ANNOUNCE[i.id] ?? `I wrote a note about ${i.id.replace("note_", "")} and pinned it up. I'm getting smarter, desu!`;

/** The part of her memory that goes to the model with each message. */
export function toPrompt(m: StoredMemory, now = new Date()): PromptMemory {
  return {
    userName: m.userName ?? undefined,
    concepts: m.concepts,
    facts: m.facts,
    episodes: m.episodes,
    interests: m.interests,
    roomItems: roomItems(m, now).map((i) => i.description),
    daysTogether: daysTogether(m, now),
    wonders: m.wonders,
    justAsked: m.justAsked ?? undefined,
  };
}
