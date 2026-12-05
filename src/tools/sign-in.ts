import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { OAuth2Client } from "google-auth-library";
import { z } from "zod";
import { isSignedIn } from "../auth/oauth.js";
import { beginSignIn, openInBrowser, type SignInAttempt } from "../auth/sign-in.js";
import { clearTokens } from "../auth/token-store.js";
import { credentialsConfigured, MISSING_CREDENTIALS_MESSAGE } from "../config/env.js";
import type { Channel } from "../services/channel-service.js";
import { toolError, toolResult } from "../utils/errors.js";

export interface ChannelCache {
  get: () => Promise<Channel>;
  reset: () => void;
  /** Adopt a sign-in change saved by another server process. */
  sync: () => void;
}

export function registerSignInTool(server: McpServer, session: OAuth2Client, channel: ChannelCache): void {
  // Set before the first await, so concurrent calls share one attempt.
  let pending: Promise<SignInAttempt> | null = null;
  let lastError: string | null = null;

  server.registerTool(
    "sign_in",
    {
      title: "Sign In to YouTube",
      description:
        "Sign in to the YouTube channel whose analytics the other tools read, or check whether you are signed in. " +
        "If not signed in, this opens Google's sign-in page in the user's browser and returns its URL (share it if the browser did not open); " +
        "the user picks their Google account (and channel, if asked) and approves read-only access. The call returns immediately; " +
        "call it again after the user has finished to confirm. When already signed in it returns the channel name. " +
        "force: true signs out locally first, to switch to another account or channel. Access is read-only and the sign-in is stored on this computer only.",
      inputSchema: {
        force: z.boolean().optional(),
      },
    },
    async (input) => {
      try {
        if (!credentialsConfigured()) {
          return toolError(MISSING_CREDENTIALS_MESSAGE, "MISSING_CREDENTIALS");
        }

        channel.sync();

        if (input.force) {
          void pending?.then((attempt) => attempt.cancel(), () => {});
          pending = null;
          clearTokens();
          session.setCredentials({});
          channel.reset();
        }

        if (isSignedIn(session)) {
          // Another Claude window may have finished signing in meanwhile.
          void pending?.then((attempt) => attempt.cancel(), () => {});
          pending = null;
          const current = await channel.get();
          return toolResult({ status: "signed_in", channel: current.title });
        }

        if (pending) {
          return toolResult({
            status: "waiting_for_browser",
            authUrl: (await pending).authUrl,
            message: "Sign-in is in progress. Finish it in the browser, then call sign_in again to confirm.",
          });
        }

        const starting = beginSignIn(session);
        pending = starting;
        const previousError = lastError;
        lastError = null;
        let attempt: SignInAttempt;
        try {
          attempt = await starting;
        } catch (error) {
          if (pending === starting) pending = null;
          throw error;
        }
        attempt.completion.then(
          () => {
            if (pending === starting) pending = null;
            channel.reset();
          },
          (error: unknown) => {
            // An attempt this tool cancelled itself (force, or signed in elsewhere) is not an error to report.
            if (pending !== starting) return;
            pending = null;
            lastError = error instanceof Error ? error.message : String(error);
          },
        );
        openInBrowser(attempt.authUrl);

        return toolResult({
          status: "browser_opened",
          authUrl: attempt.authUrl,
          message:
            "Google's sign-in page should have opened in the browser (if not, open authUrl). Choose the Google account that owns or manages the channel, " +
            "pick the channel if asked, and allow the read-only permissions (tick every checkbox). Then call sign_in again to confirm. The link expires in 5 minutes.",
          ...(previousError ? { previousAttemptError: previousError } : {}),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown error";
        const hint = isSignedIn(session)
          ? " If access was revoked or expired, call sign_in with force: true to sign in again."
          : "";
        return toolError(message + hint, "SIGN_IN_ERROR");
      }
    },
  );
}
