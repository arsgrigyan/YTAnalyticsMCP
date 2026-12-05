// Command-line sign-in for running from source: `npm run auth` and
// `npm run auth:status`. An installed plugin signs in with the sign_in tool.
import type { OAuth2Client } from "google-auth-library";
import { youtube } from "googleapis/build/src/apis/youtube/index.js";
import { credentialsConfigured, MISSING_CREDENTIALS_MESSAGE } from "../config/env.js";
import { createOAuthClient, getAuthenticatedClient, NotAuthenticatedError } from "./oauth.js";
import { beginSignIn, openInBrowser } from "./sign-in.js";

async function fetchChannelTitle(auth: OAuth2Client): Promise<string> {
  const res = await youtube({ version: "v3", auth }).channels.list({ mine: true, part: ["snippet"] });
  const title = res.data.items?.[0]?.snippet?.title;
  if (!title) {
    throw new Error("Signed in, but no YouTube channel was found for this Google account.");
  }
  return title;
}

async function printStatus(): Promise<void> {
  try {
    const client = await getAuthenticatedClient();
    console.log("Authenticated");
    console.log(`Channel: ${await fetchChannelTitle(client)}`);
  } catch (error) {
    if (error instanceof NotAuthenticatedError) {
      console.log("Not authenticated. Run `npm run auth` first.");
      process.exitCode = 1;
      return;
    }
    throw error;
  }
}

async function runSignIn(): Promise<void> {
  const client = createOAuthClient();
  const attempt = await beginSignIn(client);
  console.log("Opening browser for Google sign-in...");
  console.log(`If it doesn't open automatically, visit:\n${attempt.authUrl}\n`);
  openInBrowser(attempt.authUrl);

  await attempt.completion;
  console.log("Authentication successful.");
  console.log(`Channel: ${await fetchChannelTitle(client)}`);
}

if (!credentialsConfigured()) {
  console.error(MISSING_CREDENTIALS_MESSAGE);
  process.exitCode = 1;
} else if (process.argv.includes("--status")) {
  await printStatus();
} else {
  await runSignIn();
}
