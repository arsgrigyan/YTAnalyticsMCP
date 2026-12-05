import assert from "node:assert/strict";
import { test } from "node:test";
import { parseIso8601DurationToSeconds } from "../../src/utils/duration.js";

test("parses hours, minutes, and seconds", () => {
  assert.equal(parseIso8601DurationToSeconds("PT1H2M3S"), 3723);
});

test("parses seconds only", () => {
  assert.equal(parseIso8601DurationToSeconds("PT45S"), 45);
});

test("parses minutes only", () => {
  assert.equal(parseIso8601DurationToSeconds("PT5M"), 300);
});

test("returns 0 for a zero-length duration", () => {
  assert.equal(parseIso8601DurationToSeconds("PT0S"), 0);
});

test("returns 0 for a malformed duration", () => {
  assert.equal(parseIso8601DurationToSeconds("not-a-duration"), 0);
});
