# Nipa

A personal Android companion app: Rika, a girl from a 1983 mountain village, lives in a little room on your phone. She knows nothing about our world until you teach her, remembers what you tell her, and her room fills up with things she has learned.

Personal, non-commercial project. Rika is inspired by a character from *Higurashi*; the art here is generated for personal use only and isn't for sharing or publishing.

## What's in here

| Folder | What it is |
| --- | --- |
| `app/` | Flutter app (Android). Rika's animated room, chat, and on-device memory. |
| `backend/` | Rika's server. Runs on your own PC with a local model (Ollama), or as a Cloudflare Worker with Claude. |
| `art/` | Source art (Rika sprites, rooms, room items). The app's copies live in `app/assets/`. |
| `demo/` | A small browser demo of the room and interest rules (see "Browser demo" below). |

Art was generated locally with ComfyUI + NoobAI-XL v1.1 (inpainting for the eye and mouth frames).

## Phase 0 prototype: what works

- **Rika is alive:** she breathes, blinks every few seconds, flaps her mouth while talking, and hops when you tap her.
- **Her face follows what she says:** each reply carries a hidden tag (calm, happy, curious, surprised) that picks the expression.
- **Her room follows your clock:** morning, sunset and night backgrounds, with matching light on her.
- **She remembers:** after every few messages (and when you leave the app) the conversation is turned into memories on the phone: what she was taught and how well she understands it (level 1-5), facts about you, your interests, and a diary line.
- **She's genuinely curious:** she asks one real follow-up about what you care about, and her questions get smarter as her understanding levels rise. After each talk she notes up to 2 things she still wonders about, and opens your next visit with one ("I was thinking while you were gone...").
- **She stays in her world:** anything modern she hasn't been taught, she genuinely doesn't know, and asks you about it.
- **Her room grows from real interest:** one mention unlocks nothing. A topic has to keep coming up, across several talks on different days, before something appears: a computer magazine, then her own old beige PC ("Nipaaa~! I have a computer too now!"), then a modern one much later; a sticky note about PDFs, a penguin plushie for Linux, pinned notes for any other topic, fairy lights after a month. Each item pops in with a sparkle and Rika shows it off. Items use simple hand-drawn stand-ins until their generated art is added to `app/assets/items/` (see `itemsWithArt` in `app/lib/room_items.dart`).
- **Demo mode:** with no backend configured, the app runs with canned replies so you can try it right away.

## Run it

### 1. The app in demo mode

Needs the [Flutter SDK](https://docs.flutter.dev/get-started/install/linux/android) and Android Studio's SDK (or just the command-line tools).

```
cd app
flutter pub get
flutter run            # phone plugged in with USB debugging on
```

To build an installable APK: `flutter build apk --release`, then copy `app/build/app/outputs/flutter-apk/app-release.apk` to the phone.

### 2. Rika on your PC (local model, free)

Rika's brain runs on your PC with [Ollama](https://ollama.com), and a small Rika server on the same PC answers the phone. No cloud, no cost per message, and chats never leave your devices.

**a. Install Ollama and pull a model** (pick by graphics memory: 8 GB `qwen3:8b`, 12 GB `gemma3:12b` or `qwen3:14b`, 24 GB `gemma3:27b`):

```
curl -fsSL https://ollama.com/install.sh | sh
ollama pull gemma3:12b
```

**b. Start the Rika server** (needs Node 22.6 or newer):

```
cd backend
npm install
npm run local
```

The first run creates `backend/nipa.config.json` with a new random app token and prints it. Open http://127.0.0.1:8787/ in a browser on the PC, paste the token, and chat with her. "What did she learn?" shows the memory she would save.

**c. Start it automatically at login** (Linux, systemd):

```
./backend/local/install-service.sh
journalctl --user -u nipa-rika -f      # watch her logs
```

**d. Reach it from the phone.** Install [Tailscale](https://tailscale.com) on the PC and the phone, sign in to the same account on both, then on the PC run `tailscale serve --bg 8787`. That gives the server a private HTTPS address like `https://your-pc.your-tailnet.ts.net`, reachable only by your own devices. Don't open a port on your router. **e. Connect the app.** On the PC, run `npm run pair` in `backend/`. It shows a QR code with the server address and token. In the app, tap the gear icon, then **Scan QR code**. The app tests the connection and saves it on the phone. You can also type the address and token by hand on the same screen. (The old `--dart-define=NIPA_URL=... --dart-define=NIPA_TOKEN=...` build flags still work as a starting value.)

**When the PC is off**, Rika sleeps: eyes closed, little Zzz, and the chat box waits. The app checks every 30 seconds (and whenever you reopen it), and she wakes up and greets you when the PC is back. A message you were sending when the PC went off stays in the box. Replies can take up to 60 seconds, since a home GPU is slower than the cloud.

**Settings** (`backend/nipa.config.json`, restart the server after editing):

| Setting | Default | What it does |
| --- | --- | --- |
| `provider` | `"ollama"` | `"ollama"` for the local model, `"claude"` to use Claude instead (fill in `claude.apiKey`). |
| `host`, `port` | `127.0.0.1`, `8787` | Where the server listens. Keep `127.0.0.1`; Tailscale passes requests in. |
| `appToken` | random | The password the app sends. Change it to lock out an old phone, then pair again. |
| `publicUrl` | empty | The address in the pairing QR code. Empty means the PC's Tailscale name, found automatically. |
| `maxHistory` | `12` | Past chat turns sent with each message. |
| `ollama.model` | `gemma3:12b` | The model for chat. `ollama.reflectModel` can name a different one for memories (empty means the same). |
| `ollama.numCtx` | `8192` | Context size in tokens. Ollama's own default is too short for Rika's memory. |
| `ollama.keepAlive` | `"30m"` | How long the model stays loaded after the last message, so replies stay fast. |
| `ollama.timeoutSeconds` | `90` | How long to wait for a reply. |
| `ollama.think` | not set | Add `"think": false` for thinking models like Qwen3, so she answers without a slow thinking step. |

To try another model without editing the file: `NIPA_MODEL=qwen3:14b npm run local`.

`GET /health` needs no token and tells the app whether Rika is awake (`ready`), which provider and model she is using, and what's wrong if she isn't (Ollama off, model not pulled). When Ollama is off, `/chat` answers `503 {"error":"asleep"}`.

### 3. The backend in the cloud (Claude)

Needs a [Cloudflare](https://dash.cloudflare.com/sign-up) account (free plan is fine) and a Claude API key from the [Claude Console](https://platform.claude.com).

```
cd backend
npm install
npx wrangler login
npx wrangler secret put ANTHROPIC_API_KEY   # paste your Claude key
npx wrangler secret put APP_TOKEN           # paste a long random string (e.g. `openssl rand -hex 24`)
npx wrangler deploy                         # prints https://nipa-backend.<you>.workers.dev
```

Then run the app pointed at it:

```
cd app
flutter run --dart-define=NIPA_URL=https://nipa-backend.YOUR-NAME.workers.dev --dart-define=NIPA_TOKEN=the-same-random-string
```

The key never goes on the phone; the app only knows the Worker address and its token.

**Model:** in the Worker, both chat and memory extraction use `claude-opus-5-5` at low effort, set in `backend/wrangler.toml` (`CHAT_MODEL`, `REFLECT_MODEL`). Switching `REFLECT_MODEL` to `claude-haiku-5-5` makes the background memory step much cheaper. Refusal fallbacks are on (`fallbacks: "default"`), so a declined request is retried server-side on another model.

## Working on Rika's animation

This section is for whoever works on how Rika looks and moves. You don't need the PC server or Ollama for it: with no server set up, the app runs in demo mode with canned replies, which is enough to see every expression.

### Run the app

1. Install the [Flutter SDK](https://docs.flutter.dev/get-started/install) and Android Studio (for the Android SDK and an emulator).
2. Run it:
   ```
   cd app
   flutter pub get
   flutter run            # an Android emulator, or a phone with USB debugging on
   ```
3. Press `r` in the terminal for hot reload after changing code. New or replaced image files need a full restart (`R`).
4. Try the faces in demo mode: say "hi" (happy), anything with "pdf" (curious), any question (curious), anything else (calm). Tap Rika to make her hop. If the app is connected to a server, the gear icon has "Use demo mode instead".

`flutter test` checks the pose rules too (`app/test/memory_test.dart`), so run it after changing them.

### The art

| Folder | Files | Size |
| --- | --- | --- |
| `app/assets/rika/` | 6 poses: `rika_base.png`, `rika_base_blink.png`, `rika_talk_a.png`, `rika_exp_happy.png`, `rika_exp_curious.png`, `rika_exp_surprised.png` | 672x900, transparent PNG |
| `app/assets/rooms/` | `room_morning.jpg`, `room_sunset.jpg`, `room_night.jpg` | 768x1344 |
| `app/assets/items/` | Art for things that appear in her room (empty for now; hand-drawn stand-ins are used) | transparent PNG |

All six poses must stay the **same size with Rika in exactly the same place**, because the app swaps them in place. A frame that is shifted by even a few pixels makes her jump. The blink and talk frames only differ from `rika_base.png` in the eyes or the mouth.

The room changes with the phone's clock: morning 6:00 to 17:00, sunset 17:00 to 20:00, night 20:00 to 6:00 (`phaseFor` in `app/lib/room.dart`). At sunset and night Rika gets a warm or blue tint (`tintFor`), so her sprites should be drawn in neutral daylight.

To add art for a room item, put `app/assets/items/<id>.png` in place and add the id to `itemsWithArt` in `app/lib/room_items.dart`. The ids (`magazine_pc`, `crt_pc`, `modern_pc`, `sticky_pdf`, `penguin`, `cookbook`, `cassette`, `lights`) are in `roomItems()` in `app/lib/memory.dart`.

Bigger source art lives in `art/` at the top of the repo; the browser room (`/room` on the PC server) uses `art/sprites/`, which is a slightly different set.

### How expressions map to poses

Each reply from Rika carries a hidden face tag: `calm`, `happy`, `curious` or `surprised` (the `Face` enum in `app/lib/api.dart`). `spriteFor()` in `app/lib/rika.dart` picks the pose:

| Situation | Pose shown |
| --- | --- |
| calm | `rika_base` |
| calm, blinking | `rika_base_blink` |
| calm, talking | flips between `rika_talk_a` and `rika_base` (mouth open and closed) |
| happy | `rika_exp_happy` |
| curious | `rika_exp_curious`, blinking with `rika_base_blink` |
| surprised | `rika_exp_surprised` |
| asleep (PC off) | `rika_base_blink` (eyes closed), plus floating "z" letters |

For now only the calm face blinks and talks, because the other expressions don't have their own blink and talk frames yet. Adding them (for example `rika_exp_happy_blink.png`, `rika_exp_happy_talk.png`) means adding the files to `_sprites` and a case to `spriteFor()`.

The movement is all in `RikaView` (`app/lib/rika.dart`):

- **Breathing:** a slow 3.6 second stretch (5.6 seconds while asleep), driven by `_breath`.
- **Blinking:** every 2.2 to 5.4 seconds, eyes closed for 130 ms (`_scheduleBlink`).
- **Talking:** the mouth flips every 100 to 190 ms while a reply is shown (`_syncMouth`). How long she talks depends on the reply length (`_say` in `app/lib/home.dart`).
- **Hop:** a big bounce and a small one when tapped (`_hop`).
- **Back to calm:** strong expressions relax to calm after 6 seconds (`_say` in `app/lib/home.dart`).

All poses are stacked and stay loaded; only the opacity changes. That keeps swaps instant with no flicker, so keep it that way when adding poses.

## Browser demo

`demo/index.html`: Rika stands in her room, blinks, moves her mouth while talking, and remembers words you teach her. Serve the repo root and open it: `python -m http.server 8765`, then http://127.0.0.1:8765/demo/

### How interests grow (demo rules)

Rika only gets something for her room after you keep coming back to a topic. One mention is never enough.

1. **Curious** (first mentions): she asks what it is or wonders about it. She asks about a strange word only once, and you can teach her ("A PDF is ...").
2. **Studying** (4+ mentions over 2+ days): she has been reading about it at the clinic or the library, and brings it up in the morning.
3. **Has one!** (7+ mentions over 3+ days): "Nipaaa~ Rika has a computer too!" and the item appears in her room. At most one new item per day.

"Rika's notebook" shows what she has picked up. "Next day" fast-forwards a day for testing. Memory is kept in the browser (localStorage).

## Tests

```
cd app && flutter test          # memory rules, room unlocks, sprites, demo chat flow
cd backend && npm test          # prompt building, reply parsing, reflection, local server with a fake Ollama
```

## Next steps

1. Sharp room art at full resolution (morning, sunset, night) and art for each room item, placed in slots.
2. More expressions and pixel-aligned blink/talk frames for every expression (inpainting in ComfyUI).
3. "While you were away" studies: on app open, Rika studies a topic you care about and leaves a diary entry and a question.
4. Finding files on the phone (Phase 3) and the PC bridge (Phase 4). See the plan doc.
