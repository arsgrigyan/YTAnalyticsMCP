import { fileURLToPath } from "node:url";
import path from "node:path";

// The bundler sets this to false. An installed plugin gets its settings from
// Claude as environment variables and must never pick up an unrelated .env
// file near wherever it happens to be installed. From source, a .env in the
// project root is loaded for local development.
declare const __LOAD_DOTENV__: boolean | undefined;

if (typeof __LOAD_DOTENV__ === "undefined" || __LOAD_DOTENV__) {
  const { config: loadDotenv } = await import("dotenv");
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  // quiet: dotenv otherwise prints a tip to stdout, which would corrupt the
  // MCP stdio JSON-RPC stream.
  loadDotenv({ path: path.join(projectRoot, ".env"), quiet: true });
}

export interface GoogleCredentials {
  clientId: string;
  clientSecret: string;
}

/** The OAuth client ID and secret, trimmed; empty strings when not configured. */
export function getGoogleCredentials(source: NodeJS.ProcessEnv = process.env): GoogleCredentials {
  return {
    clientId: source.GOOGLE_CLIENT_ID?.trim() ?? "",
    clientSecret: source.GOOGLE_CLIENT_SECRET?.trim() ?? "",
  };
}

export function credentialsConfigured(credentials: GoogleCredentials = getGoogleCredentials()): boolean {
  return credentials.clientId !== "" && credentials.clientSecret !== "";
}

export const MISSING_CREDENTIALS_MESSAGE =
  "Google OAuth client ID and secret are not configured. In Claude, open the plugin's settings " +
  "(/plugin → Installed → youtube-analytics → Configure options) and enter the client ID and secret of your own " +
  "Desktop-app OAuth client, then run /reload-plugins or restart Claude. Running from source, set GOOGLE_CLIENT_ID and " +
  "GOOGLE_CLIENT_SECRET in .env instead.";

/** A 3-letter ISO 4217 code, upper-cased; anything blank or malformed falls back to USD. */
export function resolveRevenueCurrency(value: string | undefined): string {
  const code = value?.trim().toUpperCase() ?? "";
  return /^[A-Z]{3}$/.test(code) ? code : "USD";
}

export const env = {
  revenueCurrency: resolveRevenueCurrency(process.env.REVENUE_CURRENCY),
};
