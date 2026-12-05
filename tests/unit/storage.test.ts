// Token store, reach cache and session sync, against a throwaway HOME so the
// real ~/.youtube-analytics-mcp is never read or written.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { createSessionClient, isSignedIn, syncSessionWithDisk } from "../../src/auth/oauth.js";
import { clearTokens, loadTokens, saveTokens } from "../../src/auth/token-store.js";
import { loadReachCache, saveReachCache } from "../../src/cache/reach-cache.js";

process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), "yt-analytics-test-"));
const storeDir = path.join(process.env.HOME, ".youtube-analytics-mcp");
const tokenFile = path.join(storeDir, "token.json");

beforeEach(() => {
  fs.rmSync(storeDir, { recursive: true, force: true });
  process.env.GOOGLE_CLIENT_ID = "client-a";
  process.env.GOOGLE_CLIENT_SECRET = "secret";
});

const mode = (p: string) => fs.statSync(p).mode & 0o777;

test("tokens round-trip, private to the user, with no temp files left behind", () => {
  saveTokens({ access_token: "a", refresh_token: "r" });
  assert.deepEqual(loadTokens(), { access_token: "a", refresh_token: "r" });
  assert.equal(mode(storeDir), 0o700);
  assert.equal(mode(tokenFile), 0o600);
  assert.deepEqual(fs.readdirSync(storeDir), ["token.json"]);
});

test("permissions are tightened even if the folder already existed with looser ones", () => {
  fs.mkdirSync(storeDir, { mode: 0o755 });
  fs.chmodSync(storeDir, 0o755);
  saveTokens({ refresh_token: "r" });
  assert.equal(mode(storeDir), 0o700);
});

test("a damaged token file counts as signed out instead of crashing", () => {
  fs.mkdirSync(storeDir, { recursive: true });
  fs.writeFileSync(tokenFile, '{"refresh_token": "r", "acc');
  assert.equal(loadTokens(), null);
  assert.equal(isSignedIn(createSessionClient()), false);
});

test("tokens issued to a different OAuth client count as signed out", () => {
  saveTokens({ refresh_token: "r" });
  process.env.GOOGLE_CLIENT_ID = "client-b";
  assert.equal(loadTokens(), null);
});

test("token files from before client IDs were recorded still load", () => {
  fs.mkdirSync(storeDir, { recursive: true });
  fs.writeFileSync(tokenFile, JSON.stringify({ refresh_token: "r" }));
  assert.deepEqual(loadTokens(), { refresh_token: "r" });
});

test("a session picks up sign-in, channel switch and sign-out made by another process", () => {
  const session = createSessionClient();
  assert.equal(syncSessionWithDisk(session), false);

  saveTokens({ refresh_token: "r1" }); // signed in elsewhere
  assert.equal(syncSessionWithDisk(session), true);
  assert.equal(session.credentials.refresh_token, "r1");
  assert.equal(syncSessionWithDisk(session), false);

  saveTokens({ refresh_token: "r2" }); // switched channel elsewhere
  assert.equal(syncSessionWithDisk(session), true);
  assert.equal(session.credentials.refresh_token, "r2");

  clearTokens(); // signed out elsewhere
  assert.equal(syncSessionWithDisk(session), true);
  assert.equal(isSignedIn(session), false);
});

test("a refresh in a stale process does not overwrite another process's newer sign-in", () => {
  saveTokens({ refresh_token: "old" });
  const stale = createSessionClient();
  saveTokens({ refresh_token: "new" }); // another window switched channel
  stale.emit("tokens", { access_token: "fresh" });
  assert.equal(loadTokens()?.refresh_token, "new");

  const current = createSessionClient();
  current.emit("tokens", { access_token: "fresh" });
  assert.deepEqual(loadTokens(), { refresh_token: "new", access_token: "fresh" });
});

test("a damaged or old-format reach cache loads as empty or without a channel", () => {
  assert.deepEqual(loadReachCache(), { channelId: null, jobId: null, lastSyncTime: null, byDate: {} });
  saveReachCache({ channelId: "UC1", jobId: "j", lastSyncTime: "t", byDate: { "2026-12-01": {} } });
  assert.equal(loadReachCache().channelId, "UC1");
  assert.equal(mode(path.join(storeDir, "reach-cache.json")), 0o600);
  fs.writeFileSync(path.join(storeDir, "reach-cache.json"), JSON.stringify({ jobId: "j", lastSyncTime: null, byDate: {} }));
  assert.equal(loadReachCache().channelId, null);
  fs.writeFileSync(path.join(storeDir, "reach-cache.json"), "not json");
  assert.equal(loadReachCache().jobId, null);
});
