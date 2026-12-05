import type { Credentials } from "google-auth-library";
import { getGoogleCredentials } from "../config/env.js";
import { readJsonFile, removeFile, storePath, writePrivateJson } from "../utils/private-store.js";

const tokenFile = () => storePath("token.json");

/** The tokens plus the OAuth client they were issued to. */
interface StoredTokens extends Credentials {
  client_id?: string;
}

export function saveTokens(tokens: Credentials): void {
  const stored: StoredTokens = { ...tokens, client_id: getGoogleCredentials().clientId };
  writePrivateJson(tokenFile(), stored);
}

/**
 * The saved tokens, or null if there are none, the file is unreadable, or they
 * were issued to a different OAuth client than the one now configured (Google
 * would refuse to refresh them, so that counts as signed out).
 */
export function loadTokens(): Credentials | null {
  const data = readJsonFile(tokenFile());
  if (!data || typeof data !== "object") {
    return null;
  }
  const { client_id: clientId, ...tokens } = data as StoredTokens;
  if (clientId && clientId !== getGoogleCredentials().clientId) {
    return null;
  }
  return tokens;
}

export function clearTokens(): void {
  removeFile(tokenFile());
}
