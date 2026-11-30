# Rika on your own PC

Runs Rika's server on your desktop with a free local model (via [Ollama](https://ollama.com)) as her brain, and lets the phone app reach it from anywhere over [Tailscale](https://tailscale.com). No cloud account, no per-message cost, and chats never leave your devices. Rika only answers while the PC is on.

The same server code still runs on Cloudflare with Claude: the `BRAIN` setting picks which.

## 1. Install the model (once)

```
curl -fsSL https://ollama.com/install.sh | sh
ollama pull gemma3:12b        # about 8 GB; fits a 12 GB card like an RTX 3060
ollama run gemma3:12b         # optional: chat with it in the terminal to try it, /bye to quit
```

If Rika doesn't feel right on Gemma, try `ollama pull qwen3:14b` and set `OLLAMA_MODEL=qwen3:14b`.

## 2. Start Rika's server

Needs Node.js 22.6 or newer (`node --version`).

```
cd backend
npm install
npm run local
```

The first run creates `backend/local/rika.env` with your settings and a new random `APP_TOKEN` (the app's password). It is never committed. The server prints whether Ollama is running and has the model.

Check it works from the PC: `curl http://127.0.0.1:8787/health` should print `{"ok":true,"brain":"ollama"}`.

## 3. Reach it from the phone (Tailscale)

1. Install Tailscale on the PC (`curl -fsSL https://tailscale.com/install.sh | sh`, then `sudo tailscale up`) and the Tailscale app on the phone. Sign in with the same account on both.
2. In the Tailscale admin console, under DNS, turn on MagicDNS and HTTPS certificates.
3. On the PC: `sudo tailscale serve --bg 8787`. It prints your private address, like `https://your-pc.tail1234.ts.net`.

Nothing is opened on your router: only your own signed-in devices can reach that address, and the server itself still listens only on 127.0.0.1.

## 4. Point the app at it

The app reads the address and password when the APK is built. In GitHub, under the repository's Settings > Secrets and variables > Actions, set:

- `NIPA_URL` = the `https://...ts.net` address from step 3
- `NIPA_TOKEN` = the `APP_TOKEN` value from `backend/local/rika.env`

Then run the "Android APK" workflow (or push), and install the new build from the `rika-latest` release. Building locally works too: `flutter build apk --release --dart-define=NIPA_URL=... --dart-define=NIPA_TOKEN=...`.

## 5. Start it automatically (optional)

`rika.service` in this folder starts the server when you log in. Ollama's installer already starts Ollama at boot. Instructions are at the top of the file.

## Settings (`backend/local/rika.env`)

| Setting | Default | What it does |
| --- | --- | --- |
| `BRAIN` | `ollama` | `ollama` for the local model, `claude` for Claude (also needs `ANTHROPIC_API_KEY`, `CHAT_MODEL`, `REFLECT_MODEL`) |
| `OLLAMA_MODEL` | `gemma3:12b` | The model for chat and memory summaries |
| `OLLAMA_REFLECT_MODEL` | same as above | Optional different model for memory summaries |
| `OLLAMA_NUM_CTX` | `8192` | How much text the model reads at once, in tokens. Ollama's own default is too short for Rika |
| `HISTORY_TURNS` | `12` | Past chat turns sent with each message. Fewer is faster on a home GPU |
| `APP_TOKEN` | random | The password the phone sends; must match `NIPA_TOKEN` in the app |
| `HOST`, `PORT` | `127.0.0.1`, `8787` | Where the server listens. Keep `127.0.0.1` |

Restart the server after editing (`systemctl --user restart rika`, or Ctrl+C and `npm run local`).
