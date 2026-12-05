import { OAuth2Client } from "google-auth-library";
import { getGoogleCredentials } from "../config/env.js";
import { loadTokens, saveTokens } from "./token-store.js";

export function createOAuthClient(redirectUri?: string): OAuth2Client {
  const { clientId, clientSecret } = getGoogleCredentials();
  return new OAuth2Client(clientId, clientSecret, redirectUri);
}

export class NotAuthenticatedError extends Error {
  constructor() {
    super("Not signed in. Ask Claude to run the sign_in tool (or run `npm run auth` from source).");
    this.name = "NotAuthenticatedError";
  }
}

/**
 * The server's long-lived OAuth client. It always exists, so the API clients
 * can be built at startup; it only carries credentials once a refresh token
 * has been loaded from disk or obtained through sign-in.
 */
export function createSessionClient(): OAuth2Client {
  const client = createOAuthClient();
  const stored = loadTokens();
  if (stored?.refresh_token) {
    client.setCredentials(stored);
  }
  // Persist refreshed access tokens, keeping the refresh token. Skip it if
  // another server process (another Claude window) has since signed out or
  // switched channel: writing ours back would silently undo that.
  client.on("tokens", (fresh) => {
    if (loadTokens()?.refresh_token !== client.credentials.refresh_token) return;
    saveTokens({ ...client.credentials, ...fresh });
  });
  return client;
}

/**
 * Adopt a sign-in, sign-out or channel switch that another server process
 * saved since this one loaded its tokens. Returns true if the session changed.
 */
export function syncSessionWithDisk(client: OAuth2Client): boolean {
  const stored = loadTokens();
  const onDisk = stored?.refresh_token ?? null;
  if (onDisk === (client.credentials.refresh_token ?? null)) {
    return false;
  }
  client.setCredentials(stored && onDisk ? stored : {});
  return true;
}

export function isSignedIn(client: OAuth2Client): boolean {
  return Boolean(client.credentials.refresh_token);
}

export async function getAuthenticatedClient(): Promise<OAuth2Client> {
  const client = createSessionClient();
  if (!isSignedIn(client)) {
    throw new NotAuthenticatedError();
  }
  return client;
}
