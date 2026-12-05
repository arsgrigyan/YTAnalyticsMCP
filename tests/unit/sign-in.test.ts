// Exercises the loopback sign-in flow end to end against its own local
// callback server. No network: the token exchange and storage are stubbed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { OAuth2Client, type Credentials } from "google-auth-library";
import { beginSignIn } from "../../src/auth/sign-in.js";

const client = () => new OAuth2Client("test-client-id", "test-secret");

async function start(options: Parameters<typeof beginSignIn>[1] = {}) {
  const stored: Credentials[] = [];
  const attempt = await beginSignIn(client(), {
    exchangeCode: async () => ({ access_token: "a", refresh_token: "r" }),
    persist: (tokens) => stored.push(tokens),
    ...options,
  });
  const url = new URL(attempt.authUrl);
  const redirect = new URL(url.searchParams.get("redirect_uri")!);
  return { attempt, url, redirect, state: url.searchParams.get("state")!, stored };
}

test("consent URL asks only for the three read-only scopes, offline access, PKCE S256 and a loopback redirect", async () => {
  const { attempt, url, redirect } = await start();
  assert.deepEqual(url.searchParams.get("scope")!.split(" "), [
    "https://www.googleapis.com/auth/youtube.readonly",
    "https://www.googleapis.com/auth/yt-analytics.readonly",
    "https://www.googleapis.com/auth/yt-analytics-monetary.readonly",
  ]);
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.ok(url.searchParams.get("code_challenge"));
  assert.equal(redirect.hostname, "127.0.0.1");
  assert.equal(redirect.pathname, "/oauth/callback");
  attempt.cancel();
  await assert.rejects(attempt.completion, /cancelled/);
});

test("a callback with the right state completes sign-in and stores the tokens", async () => {
  const { attempt, redirect, state, stored } = await start();
  const res = await fetch(`${redirect}?code=abc&state=${state}`);
  assert.equal(res.status, 200);
  const tokens = await attempt.completion;
  assert.equal(tokens.refresh_token, "r");
  assert.deepEqual(stored, [{ access_token: "a", refresh_token: "r" }]);
});

test("a callback with a forged or missing state is refused and does not end the real sign-in", async () => {
  const { attempt, redirect, state, stored } = await start();
  assert.equal((await fetch(`${redirect}?code=evil&state=forged`)).status, 400);
  assert.equal((await fetch(`${redirect}?code=evil`)).status, 400);
  assert.equal(stored.length, 0);
  // The genuine callback still completes afterwards.
  assert.equal((await fetch(`${redirect}?code=abc&state=${state}`)).status, 200);
  await attempt.completion;
  assert.deepEqual(stored, [{ access_token: "a", refresh_token: "r" }]);
});

test("a forged error callback cannot cancel the sign-in", async () => {
  const { attempt, redirect, state } = await start();
  assert.equal((await fetch(`${redirect}?error=access_denied`)).status, 400);
  assert.equal((await fetch(`${redirect}?error=access_denied&state=forged`)).status, 400);
  assert.equal((await fetch(`${redirect}?code=abc&state=${state}`)).status, 200);
  assert.equal((await attempt.completion).refresh_token, "r");
});

test("the callback server answers one request only, then shuts down", async () => {
  const { attempt, redirect, state } = await start();
  await fetch(`${redirect}?code=abc&state=${state}`);
  await attempt.completion;
  await assert.rejects(fetch(`${redirect}?code=again&state=${state}`));
});

test("an error from Google (e.g. the user cancelled) fails the attempt", async () => {
  const { attempt, redirect, state } = await start();
  await fetch(`${redirect}?error=access_denied&state=${state}`);
  await assert.rejects(attempt.completion, /access_denied/);
});

test("a token response without a refresh token is refused", async () => {
  const { attempt, redirect, state, stored } = await start({ exchangeCode: async () => ({ access_token: "a" }) });
  await fetch(`${redirect}?code=abc&state=${state}`);
  await assert.rejects(attempt.completion, /did not return a refresh token/);
  assert.equal(stored.length, 0);
});

test("other paths on the callback server are 404", async () => {
  const { attempt, redirect } = await start();
  const res = await fetch(new URL("/other", redirect));
  assert.equal(res.status, 404);
  attempt.cancel();
  await assert.rejects(attempt.completion);
});

test("the attempt times out if the browser never comes back", async () => {
  const { attempt } = await start({ timeoutMs: 50 });
  await assert.rejects(attempt.completion, /Timed out/);
});
