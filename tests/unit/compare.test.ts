import assert from "node:assert/strict";
import { test } from "node:test";
import { change } from "../../src/utils/compare.js";

test("computes absolute and percentage change for growth", () => {
  assert.deepEqual(change(100, 150), { absolute: 50, percentage: 50 });
});

test("computes absolute and percentage change for decline", () => {
  assert.deepEqual(change(200, 150), { absolute: -50, percentage: -25 });
});

test("never divides by zero when the previous value was zero", () => {
  const result = change(0, 42);
  assert.equal(result.absolute, 42);
  assert.equal(result.percentage, null);
  assert.equal(result.reason, "Previous period value was zero");
});

test("handles no change", () => {
  assert.deepEqual(change(100, 100), { absolute: 0, percentage: 0 });
});
