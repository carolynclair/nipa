import assert from "node:assert/strict";
import test from "node:test";
import { speakable, tts, ttsConfigured, ttsRequest } from "../src/tts.ts";

test("speakable turns Rika's catchphrases into sounds and drops symbols", () => {
  assert.equal(speakable("Nipah~! Welcome back ♡"), "Nipaa! Welcome back");
  assert.equal(speakable("Mii~ I see... okay"), "Miii I see, okay");
  assert.equal(speakable("x".repeat(500)).length, 400);
});

test("voice is off until provider, key and (for ElevenLabs) a voice are set", () => {
  assert.equal(ttsConfigured({}), false);
  assert.equal(ttsConfigured({ TTS_PROVIDER: "openai", TTS_API_KEY: "k" }), true);
  assert.equal(ttsConfigured({ TTS_PROVIDER: "elevenlabs", TTS_API_KEY: "k" }), false);
  assert.equal(ttsConfigured({ TTS_PROVIDER: "elevenlabs", TTS_API_KEY: "k", TTS_VOICE: "v" }), true);
});

test("requests are shaped for each provider", () => {
  const el = ttsRequest({ TTS_PROVIDER: "elevenlabs", TTS_API_KEY: "k", TTS_VOICE: "abc" }, "Nipah~!");
  assert.match(el.url, /elevenlabs\.io\/v1\/text-to-speech\/abc/);
  assert.equal(JSON.parse(String(el.init.body)).text, "Nipaa!");
  const oa = ttsRequest({ TTS_PROVIDER: "openai", TTS_API_KEY: "k" }, "Hello");
  assert.equal(oa.url, "https://api.openai.com/v1/audio/speech");
  assert.equal(JSON.parse(String(oa.init.body)).voice, "coral");
});

test("/tts answers 501 when no voice is configured and 400 without text", async () => {
  assert.equal((await tts({}, { text: "hi" })).status, 501);
  assert.equal((await tts({}, {})).status, 400);
});
