import { CHARACTER_BIBLE, FACES, type Face } from "./character.ts";

// Shape of the memory the phone stores and sends with every request.
export interface Concept {
  name: string;
  explanation: string; // Rika's own words
  level: number; // 0-5 understanding
  firstSeen?: string;
  lastSeen?: string;
}
export interface Memory {
  userName?: string;
  concepts: Concept[];
  facts: string[];
  episodes: { summary: string; at?: string }[];
  interests: Record<string, number>;
  roomItems: string[];
  daysTogether: number;
  wonders?: string[]; // Rika's own open questions, in her voice
  justAsked?: string; // the question she opened this visit with
}

export function emptyMemory(): Memory {
  return { concepts: [], facts: [], episodes: [], interests: {}, roomItems: [], daysTogether: 1 };
}

const MAX_EPISODES = 8;
const MAX_FACTS = 40;

/** The volatile memory block that follows the cached bible. */
export function memoryBlock(m: Memory, localTime?: string): string {
  const lines: string[] = [];
  lines.push("# Things the user has taught you");
  if (m.concepts.length === 0) lines.push("Nothing yet. Everything modern is new to you.");
  for (const c of [...m.concepts].sort((a, b) => a.name.localeCompare(b.name))) {
    lines.push(`- ${c.name} (level ${clampLevel(c.level)}): ${c.explanation}`);
  }
  lines.push("", "# What you know about the user");
  if (m.userName) lines.push(`- Their name is ${m.userName}.`);
  const facts = m.facts.slice(-MAX_FACTS);
  if (facts.length === 0 && !m.userName) lines.push("Nothing yet.");
  for (const f of facts) lines.push(`- ${f}`);
  const top = Object.entries(m.interests).sort((a, b) => b[1] - a[1]).slice(0, 5);
  if (top.length) lines.push(`- They seem most interested in: ${top.map(([t]) => t).join(", ")}.`);
  const wonders = (m.wonders ?? []).filter((w) => typeof w === "string" && w.trim()).slice(0, 5);
  if (wonders.length) {
    lines.push("", "# Things you've been wondering about");
    for (const w of wonders) lines.push(`- ${w}`);
  }
  if (m.justAsked) lines.push("", `When the user arrived you greeted them and asked: "${m.justAsked}" Their next message may be the answer.`);
  lines.push("", "# Recent memories together");
  const eps = m.episodes.slice(-MAX_EPISODES);
  if (eps.length === 0) lines.push("This is your first time meeting.");
  for (const e of eps) lines.push(`- ${e.summary}`);
  lines.push("", "# Your room right now");
  lines.push(m.roomItems.length ? m.roomItems.map((i) => `- ${i}`).join("\n") : "- A tatami floor, a round purple cushion, a low wooden table, a bookshelf, a window.");
  lines.push("", `You have known the user for ${m.daysTogether} day${m.daysTogether === 1 ? "" : "s"}.`);
  if (localTime) lines.push(`It is ${localTime} for the user right now.`);
  return lines.join("\n");
}

export function clampLevel(n: number): number {
  return Math.max(0, Math.min(5, Math.round(Number.isFinite(n) ? n : 0)));
}

/** System blocks: the bible is cached; the memory block changes per request. */
export function buildSystem(m: Memory, localTime?: string) {
  return [
    { type: "text" as const, text: CHARACTER_BIBLE, cache_control: { type: "ephemeral" as const } },
    { type: "text" as const, text: memoryBlock(m, localTime) },
  ];
}

export interface ParsedReply {
  reply: string;
  face: Face;
  activity: string;
}

const STATE_RE = /<state\s+face="([a-z]+)"\s+activity="([^"]{0,60})"\s*\/>/i;

/** Splits Rika's text into the visible reply and her hidden face/activity tag. */
export function parseReply(raw: string): ParsedReply {
  const m = raw.match(STATE_RE);
  const reply = raw
    .replace(STATE_RE, "")
    .replace(/<\/?state[^>]*>/gi, "")
    .trim()
    .replace(/^rika\s*:\s*/i, "") // small local models sometimes prefix their own name
    .trim();
  let face: Face = "calm";
  let activity = "listening to you";
  if (m) {
    const f = m[1].toLowerCase();
    if ((FACES as readonly string[]).includes(f)) face = f as Face;
    if (m[2].trim()) activity = m[2].trim();
  }
  return { reply: reply || "Mii~?", face, activity };
}

// ---- Reflection: what did Rika learn from this conversation? ----

export const REFLECT_SYSTEM = `You maintain the memory of Rika, a girl from a 1983 Japanese village who lives in the user's phone and only knows modern things the user teaches her. Read the conversation and report what she learned. Output ONLY a JSON object, no prose, with exactly these keys:
{
  "userName": string or null,            // only if the user stated their name
  "newFacts": string[],                  // short facts about the user, e.g. "Likes ramen"
  "concepts": [                          // modern things the user explained or mentioned
    {"name": string, "explanation": string, "level": number}
  ],
  "interests": {"topic": number},        // topics the user cares about, 0.0-1.0 excitement shown
  "episode": string,                     // one sentence summary in Rika's voice, first person
  "wonders": string[]                    // 0-2 questions Rika is still curious about, in her voice
}
Rules for concepts: "name" is a short lowercase noun ("pdf", "linux"). "explanation" is how RIKA now understands it, in her childlike words, one sentence. "level" is her new understanding 1-5: a single mention is 1, a clear explanation is 2, repeated or deeper teaching raises it by at most 1 from her current level. Include a concept only if it came up in this conversation. Don't repeat facts already known.
Rules for wonders: each is one short, cute question Rika would ask next time about something the user cares about or taught her, that the conversation left open. Make them specific and match her understanding level ("Does the penguin computer thing have real penguins inside?" at level 1, "Can a PDF hold pictures too, or only words?" at level 3). Don't include questions that were already answered.`;

/** The reflection shape as a JSON schema, so local models (Ollama) are forced to follow it. */
export const REFLECTION_SCHEMA = {
  type: "object",
  properties: {
    userName: { type: ["string", "null"] },
    newFacts: { type: "array", items: { type: "string" } },
    concepts: {
      type: "array",
      items: {
        type: "object",
        properties: { name: { type: "string" }, explanation: { type: "string" }, level: { type: "integer" } },
        required: ["name", "explanation", "level"],
      },
    },
    interests: { type: "object", additionalProperties: { type: "number" } },
    episode: { type: "string" },
    wonders: { type: "array", items: { type: "string" } },
  },
  required: ["userName", "newFacts", "concepts", "interests", "episode", "wonders"],
} as const;

export interface Reflection {
  userName: string | null;
  newFacts: string[];
  concepts: Concept[];
  interests: Record<string, number>;
  episode: string;
  wonders: string[];
}

/** Extracts and validates the reflection JSON; never throws. */
export function parseReflection(raw: string): Reflection {
  const empty: Reflection = { userName: null, newFacts: [], concepts: [], interests: {}, episode: "", wonders: [] };
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return empty;
  let obj: any;
  try {
    obj = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return empty;
  }
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return {
    userName: str(obj.userName) || null,
    newFacts: Array.isArray(obj.newFacts) ? obj.newFacts.map(str).filter(Boolean).slice(0, 10) : [],
    concepts: Array.isArray(obj.concepts)
      ? obj.concepts
          .map((c: any) => ({ name: str(c?.name).toLowerCase(), explanation: str(c?.explanation), level: clampLevel(Number(c?.level)) }))
          .filter((c: Concept) => c.name && c.explanation)
          .slice(0, 10)
      : [],
    interests:
      obj.interests && typeof obj.interests === "object"
        ? Object.fromEntries(
            Object.entries(obj.interests)
              .filter(([k, v]) => k && typeof v === "number")
              .map(([k, v]) => [k.toLowerCase(), Math.max(0, Math.min(1, v as number))])
              .slice(0, 10),
          )
        : {},
    episode: str(obj.episode),
    wonders: Array.isArray(obj.wonders) ? obj.wonders.map(str).filter((w: string) => w && w.length <= 200).slice(0, 2) : [],
  };
}
