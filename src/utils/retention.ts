// Audience-retention helpers.

type ReportRow = Record<string, string | number>;

/** The two metrics the retention report (dimension `elapsedVideoTimeRatio`) supports. */
export const RETENTION_METRICS = ["audienceWatchRatio", "relativeRetentionPerformance"] as const;
export type RetentionMetric = (typeof RETENTION_METRICS)[number];

export const DEFAULT_SAMPLE_EVERY = 5;

export interface SampledCurve {
  pointsAvailable: number;
  sampleEvery: number;
  pointsReturned: number;
  curve: ReportRow[];
}

/**
 * Round non-integer numbers to 4 decimal places. The API returns values such as
 * audienceWatchRatio = 0.73730000000000007 (a real value the
 * API has returned); the trailing digits are noise and cost tokens. Integers are untouched.
 */
export function roundRow(row: ReportRow): ReportRow {
  const out: ReportRow = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = typeof value === "number" && !Number.isInteger(value) ? Math.round(value * 1e4) / 1e4 : value;
  }
  return out;
}

/**
 * Keep every Nth point of the ~100-point curve (one point per 1% of runtime),
 * starting with the first. `sampleEvery` is clamped to a whole number ≥ 1, so
 * 1 returns the full curve and the default of 5 returns ~20 points.
 */
export function sampleCurve(rows: ReportRow[], sampleEvery: number = DEFAULT_SAMPLE_EVERY): SampledCurve {
  const step = Math.max(1, Math.floor(Number.isFinite(sampleEvery) ? sampleEvery : DEFAULT_SAMPLE_EVERY));
  const curve = rows.filter((_, i) => i % step === 0).map(roundRow);
  return {
    pointsAvailable: rows.length,
    sampleEvery: step,
    pointsReturned: curve.length,
    curve,
  };
}

export const EMPTY_RETENTION_NOTE =
  "No retention data. YouTube withholds the retention report for videos below a watch-time threshold, " +
  "and returns nothing for a video with no views in the window.";

export const RETENTION_READING_NOTE =
  "elapsedVideoTimeRatio is the fraction of the video elapsed (0.01 = 1%). audienceWatchRatio above 1.0 " +
  "(usually near the start) reflects viewers rewatching that segment.";
