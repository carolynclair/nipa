// A tiny page to chat with Rika from a browser on the PC, before the phone app
// is pointed at this server. Served at GET / by the local server only.
export const TEST_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rika test chat</title>
<style>
  body { font: 15px/1.45 system-ui, sans-serif; max-width: 640px; margin: 24px auto; padding: 0 16px; color: #2b2233; background: #faf6fb; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  #status { font-size: 13px; color: #6b5d75; margin-bottom: 16px; }
  #log { display: flex; flex-direction: column; gap: 8px; min-height: 200px; margin-bottom: 12px; }
  .msg { padding: 8px 12px; border-radius: 12px; max-width: 85%; white-space: pre-wrap; }
  .you { align-self: flex-end; background: #e4d7ef; }
  .rika { align-self: flex-start; background: #fff; border: 1px solid #e6dcec; }
  .meta { display: block; font-size: 12px; color: #8a7b94; margin-top: 2px; }
  form { display: flex; gap: 8px; }
  input { flex: 1; padding: 8px 10px; border: 1px solid #cdbfd6; border-radius: 8px; font: inherit; }
  button { padding: 8px 14px; border: 0; border-radius: 8px; background: #7b4fa0; color: #fff; font: inherit; cursor: pointer; }
  button.secondary { background: #e4d7ef; color: #2b2233; }
  pre { background: #fff; border: 1px solid #e6dcec; border-radius: 8px; padding: 10px; overflow: auto; font-size: 12px; }
  label { font-size: 13px; color: #6b5d75; }
</style>
</head>
<body>
<h1>Rika test chat</h1>
<div id="status">Checking...</div>
<p><label>App token (from nipa.config.json) <input id="token" type="password" autocomplete="off"></label></p>
<div id="log"></div>
<form id="f"><input id="m" placeholder="Say something to Rika" autocomplete="off"><button>Send</button></form>
<p><button class="secondary" id="reflect" type="button">What did she learn?</button></p>
<pre id="out" hidden></pre>
<script>
  const $ = (id) => document.getElementById(id);
  const history = [];
  $("token").value = localStorage.getItem("nipaToken") || "";
  $("token").onchange = () => localStorage.setItem("nipaToken", $("token").value.trim());

  fetch("/health").then((r) => r.json()).then((h) => {
    $("status").textContent = (h.ready ? "Awake" : "Not ready: " + (h.detail || "")) + " · " + h.provider + " (" + h.model + ")";
  }).catch(() => { $("status").textContent = "Server not answering"; });

  function add(cls, text, meta) {
    const d = document.createElement("div");
    d.className = "msg " + cls;
    d.textContent = text;
    if (meta) { const s = document.createElement("span"); s.className = "meta"; s.textContent = meta; d.appendChild(s); }
    $("log").appendChild(d);
    return d;
  }

  async function post(path, body) {
    const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json", "x-app-token": $("token").value.trim() }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error + (j.status ? " " + j.status : ""));
    return j;
  }

  $("f").onsubmit = async (e) => {
    e.preventDefault();
    const message = $("m").value.trim();
    if (!message) return;
    $("m").value = "";
    add("you", message);
    const waiting = add("rika", "...");
    const t0 = Date.now();
    try {
      const now = new Date();
      const j = await post("/chat", { memory: {}, history, message, localTime: now.toTimeString().slice(0, 5) });
      waiting.remove();
      add("rika", j.reply, j.face + " · " + j.activity + " · " + ((Date.now() - t0) / 1000).toFixed(1) + "s");
      history.push({ role: "user", content: message }, { role: "assistant", content: j.reply });
    } catch (err) {
      waiting.textContent = "(error: " + err.message + ")";
    }
  };

  $("reflect").onclick = async () => {
    $("out").hidden = false;
    $("out").textContent = "Thinking about it...";
    try {
      $("out").textContent = JSON.stringify(await post("/reflect", { memory: {}, transcript: history }), null, 2);
    } catch (err) {
      $("out").textContent = "error: " + err.message;
    }
  };
</script>
</body>
</html>
`;
