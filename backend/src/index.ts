// Cloudflare Worker entry: Rika's brain is Claude. For the local PC version
// with Ollama, see src/local.ts.
import { claudeBrain } from "./brain.ts";
import { handle } from "./handler.ts";

export interface Env {
  ANTHROPIC_API_KEY: string;
  APP_TOKEN: string;
  CHAT_MODEL: string;
  REFLECT_MODEL: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const brain = claudeBrain({ apiKey: env.ANTHROPIC_API_KEY, chatModel: env.CHAT_MODEL, reflectModel: env.REFLECT_MODEL });
    return handle(request, { brain, appToken: env.APP_TOKEN, maxHistory: 30, log: (m) => console.error(m) });
  },
};
