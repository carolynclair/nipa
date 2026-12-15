// Shows a QR code for the phone app's settings screen ("Scan QR code"), so the
// server address and app token never have to be typed. Run on the PC:
//
//   npm run pair
//
// The address is your PC's Tailscale name (found automatically when Tailscale
// is running), or "publicUrl" in nipa.config.json if you set one.
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { loadConfig } from "./config.ts";

export function pairingLink(url: string, token: string): string {
  return `nipa://pair?url=${encodeURIComponent(url.replace(/\/+$/, ""))}&token=${encodeURIComponent(token)}`;
}

/** The PC's HTTPS name on your Tailscale network, e.g. https://my-pc.tail1234.ts.net */
export function tailscaleUrl(run: () => string = () => execFileSync("tailscale", ["status", "--json"], { encoding: "utf8", timeout: 5000 })): string | null {
  try {
    const name = String(JSON.parse(run())?.Self?.DNSName ?? "").replace(/\.$/, "");
    return name ? `https://${name}` : null;
  } catch {
    return null;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const configPath = process.env.NIPA_CONFIG ?? resolve(dirname(fileURLToPath(import.meta.url)), "..", "nipa.config.json");
  const { config } = loadConfig(configPath);
  const url = config.publicUrl || tailscaleUrl();
  if (!url) {
    console.error("Couldn't find this PC's address. Start Tailscale (and run: tailscale serve --bg 8787),");
    console.error('or put your address in nipa.config.json as "publicUrl": "https://..."');
    process.exit(1);
  }
  const link = pairingLink(url, config.appToken);
  console.log(await QRCode.toString(link, { type: "terminal", small: true }));
  console.log(`In the Nipa app: settings (gear icon) > Scan QR code.`);
  console.log(`Address: ${url}`);
  console.log(`Make sure Tailscale is serving the Rika server: tailscale serve --bg ${config.port}`);
}
