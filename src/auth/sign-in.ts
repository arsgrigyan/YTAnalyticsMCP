import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import http from "node:http";
import { CodeChallengeMethod, type Credentials, type OAuth2Client } from "google-auth-library";
import { SCOPES } from "../config/scopes.js";
import { saveTokens } from "./token-store.js";

export const CALLBACK_TIMEOUT_MS = 5 * 60 * 1000;

export interface SignInAttempt {
  /** Google's consent page. Open it in a browser to continue. */
  authUrl: string;
  /** Settles when the browser round-trip ends: resolves once tokens are saved and set on the client. */
  completion: Promise<Credentials>;
  /** Stop waiting and close the callback server. */
  cancel: () => void;
}

/**
 * Start Google's installed-app sign-in. Binds a loopback-only (127.0.0.1)
 * callback server on an ephemeral port and returns the consent URL as soon as
 * it is listening. Uses PKCE (defends against authorization-code
 * interception) and a random `state`: callbacks without it are refused and
 * ignored, so another local process can neither complete nor cancel the
 * sign-in. The server closes after the first genuine callback, or after
 * CALLBACK_TIMEOUT_MS.
 *
 * On success the tokens are written to the token store and set on `client`.
 */
export async function beginSignIn(
  client: OAuth2Client,
  options: {
    timeoutMs?: number;
    /** Swaps the token exchange with Google; for tests. */
    exchangeCode?: (code: string, redirectUri: string, codeVerifier: string) => Promise<Credentials>;
    /** Swaps where tokens are stored; for tests. Defaults to the token store. */
    persist?: (tokens: Credentials) => void;
  } = {},
): Promise<SignInAttempt> {
  const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
  if (!codeChallenge) {
    throw new Error("Failed to generate a PKCE code challenge.");
  }
  const state = randomBytes(16).toString("hex");
  const exchangeCode =
    options.exchangeCode ??
    (async (code: string, redirectUri: string, verifier: string) =>
      (await client.getToken({ code, redirect_uri: redirectUri, codeVerifier: verifier })).tokens);

  let resolveCode!: (value: { code: string; redirectUri: string }) => void;
  let rejectCode!: (reason: Error) => void;
  const codePromise = new Promise<{ code: string; redirectUri: string }>((resolve, reject) => {
    resolveCode = resolve;
    rejectCode = reject;
  });

  let settled = false;
  let redirectUri = "";
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "", "http://127.0.0.1");
    if (url.pathname !== "/oauth/callback") {
      res.writeHead(404).end();
      return;
    }
    if (settled) {
      res.writeHead(410).end();
      return;
    }

    const authCode = url.searchParams.get("code");
    const errorParam = url.searchParams.get("error");
    const returnedState = url.searchParams.get("state");

    // Google returns `state` on success and on errors alike. A request without
    // the right one did not come from this sign-in (another local process, a
    // web page probing ports, a stale tab): refuse it and keep waiting, so it
    // can neither complete nor cancel the real attempt.
    if (returnedState !== state) {
      res.writeHead(400, { "Content-Type": "text/html" });
      res.end("<h1>Sign-in link not recognised</h1><p>This doesn't match the sign-in Claude started. Return to Claude and ask it to sign in again if needed.</p>");
      return;
    }

    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(
      errorParam
        ? "<h1>Sign-in failed</h1><p>You can close this tab.</p>"
        : "<h1>Sign-in complete</h1><p>You can close this tab and return to Claude.</p>",
    );

    if (errorParam) finish(new Error(`Google returned an error: ${errorParam}`));
    else if (!authCode) finish(new Error("No authorization code received from Google."));
    else finish(null, authCode);
  });

  const timeout = setTimeout(
    () => finish(new Error("Timed out waiting for Google sign-in to complete.")),
    options.timeoutMs ?? CALLBACK_TIMEOUT_MS,
  );
  timeout.unref();

  function finish(error: Error | null, code?: string): void {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    server.close();
    if (error) rejectCode(error);
    else resolveCode({ code: code!, redirectUri });
  }

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (typeof address === "string" || address === null) {
    finish(new Error("Failed to bind the local sign-in callback server."));
    throw new Error("Failed to bind the local sign-in callback server.");
  }
  redirectUri = `http://127.0.0.1:${address.port}/oauth/callback`;

  const authUrl = client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: SCOPES,
    redirect_uri: redirectUri,
    code_challenge: codeChallenge,
    code_challenge_method: CodeChallengeMethod.S256,
    state,
  });

  const completion = codePromise.then(async ({ code, redirectUri: uri }) => {
    const tokens = await exchangeCode(code, uri, codeVerifier);
    if (!tokens.refresh_token) {
      throw new Error(
        "Google did not return a refresh token. Remove this app's access at https://myaccount.google.com/permissions and sign in again.",
      );
    }
    (options.persist ?? saveTokens)(tokens);
    client.setCredentials(tokens);
    return tokens;
  });
  // Callers may never await `completion` (e.g. the attempt is abandoned);
  // keep an unobserved rejection from crashing the process.
  completion.catch(() => {});

  return { authUrl, completion, cancel: () => finish(new Error("Sign-in was cancelled.")) };
}

/**
 * Best-effort: open a URL in the default browser. Never throws. execFile runs
 * no shell, so the URL is passed as a single argument and never re-parsed
 * (on Windows that rules out `cmd /c start`, which would split it at `&`).
 */
export function openInBrowser(url: string): void {
  const [command, args]: [string, string[]] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
        : ["xdg-open", [url]];
  try {
    execFile(command, args, () => {});
  } catch {
    // The URL is also returned to the user, so a failure here is harmless.
  }
}
