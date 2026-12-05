import assert from "node:assert/strict";
import { test } from "node:test";
import { firstRowToObject, rowsToObjects } from "../../src/utils/reports.js";

const sample = {
  columnHeaders: [
    { name: "day", columnType: "DIMENSION", dataType: "STRING" },
    { name: "views", columnType: "METRIC", dataType: "INTEGER" },
  ],
  rows: [
    ["2026-08-01", 100],
    ["2026-08-02", 200],
  ],
};

test("firstRowToObject maps the first row using column headers", () => {
  assert.deepEqual(firstRowToObject(sample), { day: "2026-08-01", views: 100 });
});

test("firstRowToObject returns an empty object when there are no rows", () => {
  assert.deepEqual(firstRowToObject({ columnHeaders: sample.columnHeaders, rows: [] }), {});
});

test("rowsToObjects maps every row", () => {
  assert.deepEqual(rowsToObjects(sample), [
    { day: "2026-08-01", views: 100 },
    { day: "2026-08-02", views: 200 },
  ]);
});

test("rowsToObjects returns an empty array when there are no rows", () => {
  assert.deepEqual(rowsToObjects({ columnHeaders: sample.columnHeaders }), []);
});
