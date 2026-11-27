// Rika's voice: turns a reply into speech with a cloud text-to-speech service.
// Off until configured; the app then just shows text and animates her mouth.
//
//   TTS_PROVIDER  "elevenlabs" or "openai"
//   TTS_API_KEY   secret for that provider
//   TTS_VOICE     ElevenLabs voice id, or an OpenAI voice name (default "coral")

export interface TtsEnv {
  TTS_PROVIDER?: string;
  TTS_API_KEY?: string;
  TTS_VOICE?: string;
}

const MAX_CHARS = 400;

const OPENAI_STYLE =
  "Voice of a small, cheerful anime girl around ten years old: bright, soft and playful, a little sing-song, " +
  "with gentle pauses. Light Japanese accent. Words like 'nipah' and 'mii' are cute sounds, said playfully.";

/** Makes Rika's chat text speakable: catchphrases spelled as they sound, no symbols. */
export function speakable(text: string): string {
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/\bnipah?~*!?/gi, (m) => (m.endsWith("!") ? "Nipaa!" : "Nipaa"))
    .replace(/\bmii~+/gi, "Miii")
    .replace(/\.\.\.|…/g, ", ")
    .replace(/[~♡♥*_#]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_CHARS);
}

export function ttsConfigured(env: TtsEnv): boolean {
  return !!env.TTS_API_KEY && (env.TTS_PROVIDER === "openai" || (env.TTS_PROVIDER === "elevenlabs" && !!env.TTS_VOICE));
}

/** The request to send to the provider, kept separate so it can be tested without a network. */
export function ttsRequest(env: TtsEnv, text: string): { url: string; init: RequestInit } {
  const input = speakable(text);
  if (env.TTS_PROVIDER === "elevenlabs") {
    return {
      url: `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(env.TTS_VOICE ?? "")}?output_format=mp3_44100_64`,
      init: {
        method: "POST",
        headers: { "content-type": "application/json", "xi-api-key": env.TTS_API_KEY ?? "" },
        body: JSON.stringify({
          text: input,
          model_id: "eleven_flash_v2_5",
          voice_settings: { stability: 0.4, similarity_boost: 0.8, style: 0.35, use_speaker_boost: true },
        }),
      },
    };
  }
  return {
    url: "https://api.openai.com/v1/audio/speech",
    init: {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${env.TTS_API_KEY ?? ""}` },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts",
        voice: env.TTS_VOICE || "coral",
        input,
        instructions: OPENAI_STYLE,
        response_format: "mp3",
      }),
    },
  };
}

/** POST /tts {text} -> audio/mpeg, or 501 when no voice is set up. */
export async function tts(env: TtsEnv, body: any): Promise<Response> {
  const text = typeof body?.text === "string" ? body.text : "";
  if (!speakable(text)) return new Response(JSON.stringify({ error: "text is required" }), { status: 400 });
  if (!ttsConfigured(env)) return new Response(JSON.stringify({ error: "voice not configured" }), { status: 501 });
  const { url, init } = ttsRequest(env, text);
  const res = await fetch(url, init);
  if (!res.ok) return new Response(JSON.stringify({ error: "upstream", status: res.status }), { status: 502 });
  return new Response(res.body, { headers: { "content-type": "audio/mpeg", "cache-control": "no-store" } });
}
