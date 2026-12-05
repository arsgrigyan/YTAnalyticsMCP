import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, daysBetween } from "../../src/utils/dates.js";
import { alignToAge, buildLeaderboard, clampWindowDays, daysTracked } from "../../src/utils/launch-race.js";

const rows = [
  { day: "2026-07-06", value: 398 },
  { day: "2026-07-07", value: 30 },
  { day: "2026-07-08", value: 4 },
  { day: "2026-07-09", value: 1 },
];

const dayRows = (start: string, values: number[]) => values.map((value, i) => ({ day: addDays(start, i), value }));

test("alignToAge indexes by days since publish, with index 0 as publish day", () => {
  assert.deepEqual(alignToAge(rows, "2026-07-06", 5), {
    daily: [398, 30, 4, 1, 0],
    cumulative: [398, 428, 432, 433, 433],
    total: 433,
  });
});

test("alignToAge does not depend on the order the API returned days in", () => {
  const shuffled = [rows[2]!, rows[0]!, rows[3]!, rows[1]!];
  assert.deepEqual(alignToAge(shuffled, "2026-07-06", 5), alignToAge(rows, "2026-07-06", 5));
});

test("alignToAge fills a missing day with zero instead of shifting later days left", () => {
  const gapped = [
    { day: "2026-07-06", value: 398 },
    // 07-07 absent
    { day: "2026-07-08", value: 4 },
  ];
  const out = alignToAge(gapped, "2026-07-06", 4);
  assert.deepEqual(out.daily, [398, 0, 4, 0]);
  assert.deepEqual(out.cumulative, [398, 398, 402, 402]);
});

test("alignToAge shifts the whole curve when the publish date shifts", () => {
  const out = alignToAge(rows, "2026-07-04", 6);
  assert.deepEqual(out.daily, [0, 0, 398, 30, 4, 1]);
  assert.deepEqual(out.cumulative, [0, 0, 398, 428, 432, 433]);
});

test("alignToAge drops rows before publish and past the window", () => {
  const noisy = [
    { day: "2026-07-05", value: 999 },
    { day: "2026-07-06", value: 398 },
    { day: "2026-07-20", value: 777 },
  ];
  const out = alignToAge(noisy, "2026-07-06", 3);
  assert.deepEqual(out.daily, [398, 0, 0]);
  assert.equal(out.total, 398);
});

test("alignToAge sums two rows that land on the same age", () => {
  const dupes = [
    { day: "2026-07-06", value: 10 },
    { day: "2026-07-06", value: 5 },
  ];
  assert.deepEqual(alignToAge(dupes, "2026-07-06", 2).daily, [15, 0]);
});

test("alignToAge of an empty API response is a zero-filled curve of the requested length", () => {
  assert.deepEqual(alignToAge([], "2026-07-06", 3), { daily: [0, 0, 0], cumulative: [0, 0, 0], total: 0 });
});

test("alignToAge returns an empty series for a zero-length window", () => {
  assert.deepEqual(alignToAge(rows, "2026-07-06", 0), { daily: [], cumulative: [], total: 0 });
});

test("alignToAge with a single point (publish day only)", () => {
  assert.deepEqual(alignToAge([{ day: "2026-07-06", value: 42 }], "2026-07-06", 1), {
    daily: [42],
    cumulative: [42],
    total: 42,
  });
});

test("daysTracked truncates a video younger than the window at its real age", () => {
  // Published 08-01, as-of 08-05 => age 4 => 5 points (day 0..4), not 7 padded ones.
  assert.equal(daysTracked(daysBetween("2026-08-01", "2026-08-05"), 7), 5);
  // 35 days old with a 7-day window => 7 points.
  assert.equal(daysTracked(daysBetween("2026-07-01", "2026-08-05"), 7), 7);
  // Published on the as-of date => publish day only.
  assert.equal(daysTracked(0, 28), 1);
  // Published after the as-of date => nothing to track.
  assert.equal(daysTracked(-3, 28), 0);
});

test("clampWindowDays keeps window_days in 1-90", () => {
  assert.equal(clampWindowDays(), 28);
  assert.equal(clampWindowDays(365), 90);
  assert.equal(clampWindowDays(0), 1);
  assert.equal(clampWindowDays(-5), 1);
  assert.equal(clampWindowDays(14), 14);
});

test("buildLeaderboard ranks at the oldest day every video has reached, not on lifetime totals", () => {
  // The new video is ahead at day 4 (18) while the older one's total is far bigger.
  const newer = alignToAge(dayRows("2026-08-01", [10, 5, 2, 1, 0]), "2026-08-01", 5);
  const older = alignToAge(dayRows("2026-07-01", [3, 1, 1, 0, 0, 900, 900]), "2026-07-01", 7);
  assert.deepEqual(newer.cumulative, [10, 15, 17, 18, 18]);
  assert.equal(older.total, 1805);

  const out = buildLeaderboard([
    { videoId: "older", title: "Older one", cumulative: older.cumulative },
    { videoId: "newer", title: "New one", cumulative: newer.cumulative },
  ]);
  assert.equal(out.comparableAtDay, 4);
  assert.deepEqual(out.leaderboard, [
    { videoId: "newer", title: "New one", value: 18 },
    { videoId: "older", title: "Older one", value: 5 },
  ]);
});

test("buildLeaderboard ignores untracked videos and handles none tracked", () => {
  assert.deepEqual(buildLeaderboard([]), { comparableAtDay: null, leaderboard: [] });
  assert.deepEqual(buildLeaderboard([{ videoId: "a", cumulative: [] }]), { comparableAtDay: null, leaderboard: [] });
  const out = buildLeaderboard([
    { videoId: "a", cumulative: [] },
    { videoId: "b", cumulative: [7] },
  ]);
  assert.equal(out.comparableAtDay, 0);
  assert.deepEqual(out.leaderboard, [{ videoId: "b", title: undefined, value: 7 }]);
});
