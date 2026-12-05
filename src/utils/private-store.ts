// Files under ~/.youtube-analytics-mcp: readable only by the user, written
// atomically, and ignored (not fatal) if damaged. Several server processes can
// run at once (one per Claude window), so a half-written file must never be
// visible and an unreadable one must not stop the server from starting.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Path of a file in the store directory. Resolved on each call, so tests can point HOME elsewhere. */
export function storePath(name: string): string {
  return path.join(os.homedir(), ".youtube-analytics-mcp", name);
}

/** Parsed JSON, or null if the file is missing or unreadable. */
export function readJsonFile(file: string): unknown {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf-8");
  } catch {
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch {
    console.error(`[youtube-analytics-mcp] Ignoring unreadable ${path.basename(file)}.`);
    return null;
  }
}

/** Write JSON readable only by the user: directory 700, file 600, replaced in one step. */
export function writePrivateJson(file: string, data: unknown): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700); // mkdirSync's mode only applies when it creates the directory
  const temp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

export function removeFile(file: string): void {
  fs.rmSync(file, { force: true });
}
