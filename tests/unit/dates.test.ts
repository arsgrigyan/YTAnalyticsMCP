import assert from "node:assert/strict";
import { test } from "node:test";
import { InvalidDateRangeError, addDays, daysBetween, pacificDate, periodFromPreset, resolvePeriod, yesterday } from "../../src/utils/dates.js";

test("addDays adds and subtracts across month/year boundaries", () => {
  assert.equal(addDays("2026-01-01", -1), "2025-12-31");
  assert.equal(addDays("2026-08-19", 1), "2026-08-20");
});

test("periodFromPreset ends yesterday and spans the right number of days", () => {
  const period = periodFromPreset("last_7_days");
  assert.equal(period.endDate, yesterday());
  assert.equal(addDays(period.startDate, 6), period.endDate);
});

test("resolvePeriod defaults to last_28_days when nothing is given", () => {
  const period = resolvePeriod({});
  assert.equal(period.endDate, yesterday());
  assert.equal(addDays(period.startDate, 27), period.endDate);
});

test("resolvePeriod uses explicit dates when given", () => {
  const period = resolvePeriod({ start_date: "2026-01-01", end_date: "2026-01-10" });
  assert.deepEqual(period, { startDate: "2026-01-01", endDate: "2026-01-10" });
});

test("resolvePeriod rejects preset combined with explicit dates", () => {
  assert.throws(
    () => resolvePeriod({ start_date: "2026-01-01", end_date: "2026-01-10", preset: "last_7_days" }),
    InvalidDateRangeError,
  );
});

test("resolvePeriod rejects start_date after end_date", () => {
  assert.throws(() => resolvePeriod({ start_date: "2026-01-10", end_date: "2026-01-01" }), InvalidDateRangeError);
});

test("resolvePeriod rejects end_date in the future", () => {
  const tomorrow = addDays(yesterday(), 2);
  assert.throws(() => resolvePeriod({ start_date: "2020-01-01", end_date: tomorrow }), InvalidDateRangeError);
});

test("yesterday is the previous Pacific-time calendar day, the day boundary YouTube Analytics uses", () => {
  assert.equal(yesterday(new Date("2026-08-07T12:00:00Z")), "2026-08-06"); // 05:00 PDT on Aug 7
  assert.equal(yesterday(new Date("2026-01-01T00:30:00Z")), "2025-12-30"); // still Dec 31 in PST
  assert.equal(yesterday(new Date("2026-03-01T23:59:59Z")), "2026-02-28"); // 15:59 PST on Mar 1
});

test("pacificDate gives the Pacific calendar date of an instant, across DST", () => {
  assert.equal(pacificDate("2026-12-01T03:00:00Z"), "2026-11-30"); // 19:00 PST the evening before
  assert.equal(pacificDate("2026-12-01T08:00:00Z"), "2026-12-01"); // midnight PST
  assert.equal(pacificDate("2026-07-01T06:59:59Z"), "2026-06-30"); // 23:59 PDT
  assert.equal(pacificDate("2026-07-01T07:00:00Z"), "2026-07-01"); // midnight PDT
  assert.equal(pacificDate("2026-11-28T15:00:17Z"), "2026-11-28");
});

test("daysBetween counts whole days, negative when reversed", () => {
  assert.equal(daysBetween("2026-07-06", "2026-07-06"), 0);
  assert.equal(daysBetween("2026-07-06", "2026-07-13"), 7);
  assert.equal(daysBetween("2026-07-13", "2026-07-06"), -7);
  assert.equal(daysBetween("2026-12-30", "2027-01-02"), 3);
});

test("daysBetween does not drift across DST boundaries", () => {
  // 2026-11-01 is the US fall-back; 2026-03-08 the spring-forward.
  assert.equal(daysBetween("2026-10-20", "2026-11-20"), 31);
  assert.equal(daysBetween("2026-03-01", "2026-04-01"), 31);
});
