import assert from "node:assert/strict";
import { test } from "node:test";
import { comparePeriods } from "../../src/tools/compare-periods.js";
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

const overview = (startDate: string, views: number) => ({
  period: { startDate, endDate: startDate },
  views,
  watchTimeHours: views / 10,
  averageViewDurationSeconds: 60,
  averageViewPercentage: 40,
  subscribersGained: 0,
  subscribersLost: 0,
  netSubscribers: 0,
  estimatedRevenue: null,
  currency: null,
});

test("compare_periods reports growth from the previous period to the current one", async () => {
  const views: Record<string, number> = { "2026-10-01": 4, "2026-11-01": 1455 };
  const service = { getChannelOverview: async (p: { startDate: string }) => overview(p.startDate, views[p.startDate]!) };
  const result = await comparePeriods(service, {
    current_period: { start_date: "2026-11-01", end_date: "2026-11-30" },
    previous_period: { start_date: "2026-10-01", end_date: "2026-10-31" },
  });
  assert.equal(result.current.views, 1455);
  assert.equal(result.previous.views, 4);
  assert.deepEqual(result.changes.views, { absolute: 1451, percentage: 36275 });
  assert.match(result.comparison, /2026-10-01.*previous.*2026-11-01.*current/);
});
