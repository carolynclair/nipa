# Nipa

A personal Android companion app: Rika, a girl from a 1983 mountain village, lives in a little room on your phone. She knows nothing about our world until you teach her, remembers what you tell her, and her room fills up with things she has learned.

Personal, non-commercial project. Rika is inspired by a character from *Higurashi*; the art here is generated for personal use only and isn't for sharing or publishing.

## What's in here

| Folder | What it is |
| --- | --- |
| `app/` | Flutter app (Android). 3D Rika in her room, chat, and on-device memory. |
| `app/assets/viewer/` | The 3D Rika viewer (three.js + three-vrm, bundled so it works offline). The app shows it in a WebView; it also runs in a browser: serve the repo root (`python -m http.server 8765`) and open http://127.0.0.1:8765/app/assets/viewer/ |
| `tools/` | `recolor_standin.py`: recolours pixiv's sample VRM into the Rika-coloured stand-in. |
| `backend/` | Rika's server: runs as a Cloudflare Worker with Claude, or on your own PC with a local model (`backend/local/`). |
| `art/` | Source art. Rooms (768x1344) and Rika's frames: each differs from `rika_base.png` only in the eyes or mouth, so frames swap in place. `art/sprites/` has them cut out. Made locally with ComfyUI + NoobAI-XL v1.1 (inpainting for eyes and mouth). The app's copies live in `app/assets/`. |
| `demo/` | A small browser demo of the look and feel (keyword script, no AI): `python -m http.server 8765`, then open http://127.0.0.1:8765/demo/ |

## 3D Rika

- **Her body is a VRM model**, the standard 3D anime avatar format. Until Rika's own VRoid model exists she uses a stand-in (pixiv's freely licensed sample, recoloured to violet hair and eyes). Export Rika from VRoid Studio as **VRM 1.0**, save it as `app/assets/viewer/models/rika.vrm`, and the app uses it automatically. In the browser viewer, the ⋯ menu can load any .vrm to try it.
- **She's alive on her own:** breathing, weight shifts, blinking (sometimes double), glancing around, hair and clothes physics. Left alone she looks around the room, stretches, hums, or yawns; late at night she's drowsy.
- **She reacts:** 8 faces (calm, happy, curious, surprised, sad, pouty, shy, sleepy) and gestures (nod, tilt, shake, bounce, flinch, wave), chosen by Claude in each reply's hidden state tag. Her eyes follow your finger, she looks down while you type, head pats make her happy and then shy, a poke startles her.
- **Lip sync:** from her line's vowels, or from the actual audio when she has a voice.
- **Her room:** the painted rooms, softly out of focus behind her, lit by the clock, with dust motes by day and fireflies at night, and synthesized room sounds (evening cicadas, wind chimes, crickets, breeze).
- **Voice (optional):** the backend's `/tts` uses ElevenLabs or OpenAI; see `backend/wrangler.toml`. Without it she speaks in text only.
- **Fallback:** if a phone can't run WebGL, the app falls back to the 2D sprites.

## Phase 0 prototype: what works

- **Rika is alive:** she breathes, blinks every few seconds, flaps her mouth while talking, and hops when you tap her.
- **Her face follows what she says:** each reply carries a hidden tag (calm, happy, curious, surprised) that picks the expression. All six frames are one drawing, so swaps never jump; curious adds a little head tilt, and talking mixes two mouth shapes.
- **Her room follows your clock:** morning, sunset and night backgrounds, with matching light on her.
- **She remembers:** after every few messages (and when you leave the app) the conversation is turned into memories on the phone: what she was taught and how well she understands it (level 1-5), facts about you, your interests, and a diary line.
- **She's genuinely curious:** she asks one real follow-up about what you care about, and her questions get smarter as her understanding levels rise. After each talk she notes up to 2 things she still wonders about, and opens your next visit with one ("I was thinking while you were gone...").
- **She stays in her world:** anything modern she hasn't been taught, she genuinely doesn't know, and asks you about it.
- **Her room grows from real interest:** one mention unlocks nothing. A topic has to keep coming up, across several talks on different days, before something appears: a computer magazine, then her own old beige PC ("Nipaaa~! I have a computer too now!"), then a modern one much later; a handheld game, a stack of books, a potted plant, a sticky note about PDFs, a penguin plushie for Linux, pinned notes for any other topic, fairy lights after a month. She gets at most one new thing a day. Each item pops in with a sparkle and Rika shows it off. Items with generated art (`art/items/`, copied to `app/assets/items/` and listed in `itemsWithArt`) use it; the rest use simple hand-drawn stand-ins.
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

### 2. The backend (real Rika)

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

**Model:** both chat and memory extraction use `claude-opus-5-5` at low effort, set in `backend/wrangler.toml` (`CHAT_MODEL`, `REFLECT_MODEL`). Switching `REFLECT_MODEL` to `claude-haiku-5-5` makes the background memory step much cheaper. Refusal fallbacks are on (`fallbacks: "default"`), so a declined request is retried server-side on another model.

### 3. Or: run Rika on your own PC

To use a free local model on your desktop instead of Claude, with the phone connecting over Tailscale, follow [`backend/local/README.md`](backend/local/README.md).

## Tests

```
cd app && flutter test          # memory rules, room unlocks, sprites, demo chat flow
cd backend && npm test          # prompt building, reply/state parsing, reflection parsing, voice requests
```

## Next steps

1. Sharp room art at full resolution (morning, sunset, night) and art for each room item, placed in slots.
2. More expressions and pixel-aligned blink/talk frames for every expression (inpainting in ComfyUI).
3. "While you were away" studies: on app open, Rika studies a topic you care about and leaves a diary entry and a question.
4. Finding files on the phone (Phase 3) and the PC bridge (Phase 4). See the plan doc.
