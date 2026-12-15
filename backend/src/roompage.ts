// Rika in her room, in the browser: the demo's art with the real model behind it.
// Served at GET /room by the local server only, with its pictures under /art/.
// What she remembers lives on the server (room.ts), not in the browser.
import { readFileSync } from "node:fs";

const ART = new URL("../../art/", import.meta.url);
const FRAMES = ["rika_base", "rika_base_blink", "rika_talk_a", "rika_talk_b", "rika_nipah", "rika_surprised"];
const FILES = [...FRAMES.map((f) => `sprites/${f}.png`), ...["morning", "sunset", "night"].map((r) => `room_${r}.png`), "items/computer.png", "items/plush.png"];

/** GET routes for the page and exactly the pictures it uses (no other files are exposed). */
export function roomRoutes(): Record<string, () => Response> {
  const routes: Record<string, () => Response> = {
    "/room": () => new Response(ROOM_PAGE, { headers: { "content-type": "text/html; charset=utf-8" } }),
  };
  for (const f of FILES) {
    routes[`/art/${f}`] = () =>
      new Response(new Uint8Array(readFileSync(new URL(f, ART))), { headers: { "content-type": "image/png", "cache-control": "max-age=3600" } });
  }
  return routes;
}

const ROOM_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rika</title>
<style>
  :root { --ink:#2a2140; --paper:#fbf7ff; --accent:#7a5cc7; --line:#d9ccf2; }
  * { box-sizing:border-box; }
  html,body { margin:0; height:100%; background:#14101f; font-family:system-ui,sans-serif; color:var(--ink); }
  .phone { position:relative; width:min(100vw, calc(100vh * 768 / 1344)); aspect-ratio:768/1344; margin:0 auto; overflow:hidden; }
  .room { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
  .rika { position:absolute; left:50%; bottom:21%; height:54%; aspect-ratio:533/1154; transform:translateX(-50%); }
  .body { position:absolute; inset:0; transform-origin:50% 100%; animation:breathe 4s ease-in-out infinite; }
  .body img { position:absolute; inset:0; width:100%; height:100%; visibility:hidden; }
  .body img.on { visibility:visible; }
  @keyframes breathe { 50% { transform:scaleY(1.008); } }
  @media (prefers-reduced-motion:reduce) { .body { animation:none; } }
  .item { position:absolute; transform:translate(-50%,0); }
  .item img { display:block; width:100%; }
  .item.emoji { font-size:min(9vw, calc(100vh * .05)); line-height:1; }
  .item.note { width:13%; aspect-ratio:1; padding:1%; display:grid; place-items:center; text-align:center; overflow:hidden; overflow-wrap:anywhere;
    background:#fff3a8; color:#5a4636; font:italic 700 min(2.4vw, calc(100vh * .0135))/1.1 system-ui,sans-serif; border-radius:4px; box-shadow:0 2px 6px #0005; rotate:-3deg; }
  .item.note:nth-child(even) { background:#ffd6e4; rotate:4deg; }
  .item.lights { left:50%; top:20%; width:80%; display:flex; justify-content:space-between; }
  .item.lights i { width:10px; height:10px; border-radius:50%; background:#ffe27a; box-shadow:0 0 10px 3px #ffe27a99; }
  .item.lights i:nth-child(even) { background:#ffb3c7; box-shadow:0 0 10px 3px #ffb3c799; margin-top:8px; }
  .item.fresh { animation:pop .7s cubic-bezier(.3,1.6,.5,1); }
  @keyframes pop { from { scale:0; } }
  .notebook { position:absolute; inset:48px 4% auto; max-height:62%; overflow:auto; z-index:5; background:var(--paper); border:2px solid var(--line); border-radius:14px; padding:12px 16px; font-size:14px; line-height:1.4; box-shadow:0 4px 18px #0006; overflow-wrap:anywhere; }
  .notebook h2 { margin:0; font-size:18px; color:var(--accent); } .notebook h3 { margin:12px 0 2px; font-size:14px; } .notebook p { margin:3px 0; }
  .status { position:absolute; top:8px; left:8px; right:8px; display:flex; justify-content:space-between; gap:8px; font-size:13px; z-index:6; }
  .status button { padding:4px 12px; border-radius:999px; font-size:13px; white-space:nowrap; }
  .status span { background:#2a2140c0; color:#fff; padding:4px 12px; border-radius:999px; }
  .box { position:absolute; left:4%; right:4%; bottom:2%; padding:14px; background:#fbf7ffee; border:2px solid var(--line); border-radius:14px; box-shadow:0 4px 18px #0006; }
  .name { position:absolute; top:-14px; left:14px; background:var(--accent); color:#fff; font-weight:700; padding:2px 12px; border-radius:10px; font-size:14px; }
  .you { font-size:12px; color:#6b5d75; overflow-wrap:anywhere; }
  .text { font-size:clamp(14px,2.2vh,18px); line-height:1.4; min-height:2.8em; max-height:30vh; overflow:auto; overflow-wrap:anywhere; }
  form { display:flex; gap:6px; margin-top:6px; }
  input { flex:1; min-width:0; padding:7px 10px; border-radius:10px; border:1px solid var(--line); font:inherit; }
  button { border:0; border-radius:10px; padding:7px 14px; background:var(--accent); color:#fff; font:inherit; cursor:pointer; }
  button:disabled { opacity:.5; }
  [hidden] { display:none !important; }
</style>
</head>
<body>
<div class="phone">
  <img class="room" id="room" alt="">
  <div id="items"></div>
  <div class="rika"><div class="body" id="body" role="img" aria-label="Rika">
${FRAMES.map((f) => `    <img data-f="${f}" src="/art/sprites/${f}.png" alt=""${f === "rika_base" ? ' class="on"' : ""}>`).join("\n")}
  </div></div>
  <div class="status"><span id="status">Checking...</span><button id="memBtn" type="button" hidden>Our memories ♡</button></div>
  <div class="notebook" id="notebook" hidden></div>
  <div class="box">
    <div class="name">Rika</div>
    <div class="you" id="you"></div>
    <div class="text" id="text" aria-live="polite"></div>
    <form id="key" hidden><input id="token" type="password" aria-label="App token" placeholder="App token (from nipa.config.json)" autocomplete="off"><button>Save</button></form>
    <form id="f"><input id="m" aria-label="Message" placeholder="Say something to Rika" autocomplete="off"><button id="send">Send</button></form>
  </div>
</div>
<script>
  const $ = (id) => document.getElementById(id);
  const FACE = { calm: "rika_base", happy: "rika_nipah", curious: "rika_base", surprised: "rika_surprised" };
  let mood = "rika_base", talking = false, turn = 0;

  function show(frame) { for (const i of $("body").children) i.classList.toggle("on", i.dataset.f === frame); }
  function setRoom() {
    const h = new Date().getHours();
    const src = "/art/room_" + (h >= 6 && h < 17 ? "morning" : h >= 17 && h < 20 ? "sunset" : "night") + ".png";
    if ($("room").getAttribute("src") !== src) $("room").src = src;
  }
  setRoom(); setInterval(setRoom, 60000);

  (function blink() {
    setTimeout(() => {
      if (!talking && mood === "rika_base") { show("rika_base_blink"); setTimeout(() => { if (!talking) show(mood); }, 140); }
      blink();
    }, 2500 + Math.random() * 3500);
  })();

  function say(line, face) {
    const mine = ++turn;
    mood = FACE[face] || "rika_base"; talking = true;
    let i = 0;
    (function step() {
      if (mine !== turn) return;
      $("text").textContent = line.slice(0, ++i);
      $("text").scrollTop = $("text").scrollHeight;
      if (i >= line.length) { talking = false; show(mood); return; }
      // Only the calm face has mouth frames; the others hold their expression.
      show(mood !== "rika_base" ? mood : i % 4 < 2 ? "rika_talk_a" : "rika_talk_b");
      setTimeout(step, 28);
    })();
  }

  // Where things sit: [centre x %, bottom %, width %], clear of Rika in the middle.
  const PICTURES = { crt_pc: ["computer", 18, 21, 28], modern_pc: ["computer", 18, 21, 28], penguin: ["plush", 85, 22, 15] };
  const EMOJI = { magazine_pc: ["📰", 70, 23], cookbook: ["📖", 88, 34], cassette: ["📼", 12, 41] };
  const NOTES = [[20, 64], [80, 64], [16, 52], [84, 52], [26, 74], [74, 74]];
  let shown = null;
  function drawItems(items) {
    const ids = items.map((i) => i.id);
    if (shown && ids.join() === shown.join()) return;
    let note = 0;
    const els = [];
    for (const { id, description } of items) {
      if (id === "crt_pc" && ids.includes("modern_pc")) continue;
      const d = document.createElement("div");
      d.className = "item"; d.title = description;
      const place = (x, y) => { d.style.left = x + "%"; d.style.bottom = y + "%"; };
      if (PICTURES[id]) {
        const [file, x, y, w] = PICTURES[id], img = document.createElement("img");
        img.src = "/art/items/" + file + ".png"; img.alt = description; d.append(img); place(x, y); d.style.width = w + "%";
      } else if (EMOJI[id]) { d.className += " emoji"; d.textContent = EMOJI[id][0]; place(EMOJI[id][1], EMOJI[id][2]); }
      else if (id === "lights") { d.className += " lights"; for (let i = 0; i < 16; i++) d.append(document.createElement("i")); }
      else if (note < NOTES.length) { d.className += " note"; d.textContent = id === "sticky_pdf" ? "PDF = paper in the phone!" : id.slice(5) + " ♡"; place(...NOTES[note++]); }
      if (shown && !shown.includes(id)) d.className += " fresh";
      els.push(d);
    }
    shown = ids;
    $("items").replaceChildren(...els);
  }

  async function post(path, body = {}) {
    const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json", "x-app-token": token() }, body: JSON.stringify(body) });
    const j = await r.json();
    if (r.status === 401) { needKey(true); throw new Error("token"); }
    if (!r.ok) throw new Error(j.error);
    return j;
  }
  function oops(err) {
    $("text").textContent = err.message === "token" ? "That app token isn't right. Paste it again."
      : err.message === "asleep" ? "Rika is asleep (Ollama isn't running)." : "(error: " + err.message + ")";
  }
  /** Shows what came back: her line, her room, and anything new she wants to show off. */
  function respond(j) {
    $("status").textContent = "Day " + j.days + " · " + j.activity;
    $("memBtn").hidden = false;
    if (j.you) $("you").textContent = "You: " + j.you;
    drawItems(j.items);
    say(j.reply, j.face);
    const mine = turn;
    if (j.announce) setTimeout(() => { if (mine === turn) say(j.announce, "happy"); }, j.reply.length * 32 + 3500);
  }
  async function visit() {
    $("send").disabled = true; $("text").textContent = "...";
    try { respond(await post("/room/visit")); } catch (err) { oops(err); }
    finally { $("send").disabled = false; if (!$("f").hidden) $("m").focus(); }
  }

  $("memBtn").onclick = async () => {
    const box = $("notebook");
    if (!box.hidden) { box.hidden = true; return; }
    const add = (tag, text) => { const e = document.createElement(tag); e.textContent = text; box.append(e); };
    const section = (title, lines) => { add("h3", title); for (const l of lines.length ? lines : ["Nothing yet."]) add("p", l); };
    try {
      const m = await post("/room/memories");
      box.replaceChildren();
      add("h2", "Our memories ♡");
      section("Things I learned from you", m.concepts.map((c) => c.name + " " + "★".repeat(c.level) + "☆".repeat(5 - c.level) + " " + c.explanation));
      section("About you", [...(m.userName ? ["Your name is " + m.userName] : []), ...m.facts]);
      section("In my room", m.items.map((i) => i.description));
      section("Our days", m.episodes.map((e) => new Date(e.at).toLocaleDateString() + ": " + e.summary));
      box.hidden = false;
    } catch (err) { oops(err); }
  };

  function needKey(on) { $("key").hidden = !on; $("f").hidden = on; }
  // Same storage key as the test page, so a token saved there works here too.
  const token = () => localStorage.getItem("nipaToken") || "";
  $("key").onsubmit = (e) => {
    e.preventDefault();
    const t = $("token").value.trim();
    if (!t) return;
    localStorage.setItem("nipaToken", t); needKey(false); visit();
  };
  needKey(!token());
  if (token()) visit(); else $("status").textContent = "Paste your app token to come in";

  $("f").onsubmit = async (e) => {
    e.preventDefault();
    const message = $("m").value.trim();
    if (!message || $("send").disabled) return;
    $("m").value = ""; $("send").disabled = true; $("notebook").hidden = true;
    turn++; talking = false; mood = "rika_base"; show(mood);
    $("you").textContent = "You: " + message; $("text").textContent = "...";
    try { respond(await post("/room/chat", { message })); }
    catch (err) { $("m").value = message; oops(err); }
    finally { $("send").disabled = false; if (!$("f").hidden) $("m").focus(); }
  };
</script>
</body>
</html>
`;
