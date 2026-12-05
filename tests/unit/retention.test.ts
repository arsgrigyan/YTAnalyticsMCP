import assert from "node:assert/strict";
import { test } from "node:test";
import { roundRow, sampleCurve } from "../../src/utils/retention.js";

const round2 = (n: number) => Math.round(n * 100) / 100;
const curve = (length: number) =>
  Array.from({ length }, (_, i) => ({ elapsedVideoTimeRatio: round2((i + 1) / 100), audienceWatchRatio: 1 - i / 100 }));

test("sampleCurve keeps every Nth point starting with the first, and reports both counts", () => {
  const out = sampleCurve(curve(10), 5);
  assert.equal(out.pointsAvailable, 10);
  assert.equal(out.sampleEvery, 5);
  assert.equal(out.pointsReturned, 2);
  assert.deepEqual(
    out.curve.map((p) => p.elapsedVideoTimeRatio),
    [0.01, 0.06],
  );
});

test("sampleCurve defaults to every 5th point (~20 of ~100)", () => {
  const out = sampleCurve(curve(100));
  assert.equal(out.sampleEvery, 5);
  assert.equal(out.pointsReturned, 20);
});

test("sample_every = 1 returns the whole curve", () => {
  assert.equal(sampleCurve(curve(10), 1).pointsReturned, 10);
});

test("sample_every below 1 or fractional is clamped to a whole number >= 1", () => {
  assert.equal(sampleCurve(curve(10), 0).sampleEvery, 1);
  assert.equal(sampleCurve(curve(10), -3).sampleEvery, 1);
  assert.equal(sampleCurve(curve(10), 2.7).sampleEvery, 2);
});

test("an empty API response yields an empty curve, not an error", () => {
  assert.deepEqual(sampleCurve([], 5), { pointsAvailable: 0, sampleEvery: 5, pointsReturned: 0, curve: [] });
});

test("a single-point curve is returned whatever sample_every is", () => {
  const out = sampleCurve(curve(1), 5);
  assert.equal(out.pointsReturned, 1);
  assert.equal(out.curve[0]?.elapsedVideoTimeRatio, 0.01);
});

test("roundRow strips float noise to 4 places but leaves integers and strings alone", () => {
  // 0.73730000000000007 is a real value the API has returned.
  assert.deepEqual(roundRow({ audienceWatchRatio: 0.73730000000000007, views: 437, day: "2026-07-06" }), {
    audienceWatchRatio: 0.7373,
    views: 437,
    day: "2026-07-06",
  });
  assert.equal(sampleCurve([{ audienceWatchRatio: 1.06780000001 }], 1).curve[0]?.audienceWatchRatio, 1.0678);
});
