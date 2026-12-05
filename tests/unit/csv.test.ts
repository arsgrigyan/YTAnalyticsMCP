import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCsv } from "../../src/utils/csv.js";

test("parses header and data rows", () => {
  const rows = parseCsv("date,video_id,impressions\n2026-08-01,abc123,100\n2026-08-02,def456,200\n");
  assert.deepEqual(rows, [
    ["date", "video_id", "impressions"],
    ["2026-08-01", "abc123", "100"],
    ["2026-08-02", "def456", "200"],
  ]);
});

test("skips blank lines", () => {
  const rows = parseCsv("a,b\n1,2\n\n3,4\n");
  assert.deepEqual(rows, [
    ["a", "b"],
    ["1", "2"],
    ["3", "4"],
  ]);
});

test("returns an empty array for empty input", () => {
  assert.deepEqual(parseCsv(""), []);
});
