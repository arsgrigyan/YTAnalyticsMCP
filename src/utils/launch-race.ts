// Launch-race helpers: compare videos by "days since publish" rather than by
// calendar date.

import { daysBetween } from "./dates.js";

export const DEFAULT_WINDOW_DAYS = 28;
export const MAX_WINDOW_DAYS = 90;

export const LAUNCH_METRICS = ["views", "estimatedMinutesWatched"] as const;
export type LaunchMetric = (typeof LAUNCH_METRICS)[number];

export interface DailyPoint {
  /** YYYY-MM-DD, as the API reports it. */
  day: string;
  value: number;
}

export interface AgeSeries {
  /** Per-day value at each whole day of age; index 0 = publish day. Missing days are 0. */
  daily: number[];
  /** Running sum of `daily`. */
  cumulative: number[];
  total: number;
}

/** Clamp to a whole number of days in [1, 90]. */
export function clampWindowDays(windowDays: number = DEFAULT_WINDOW_DAYS): number {
  const n = Number.isFinite(windowDays) ? Math.floor(windowDays) : DEFAULT_WINDOW_DAYS;
  return Math.min(Math.max(1, n), MAX_WINDOW_DAYS);
}

/**
 * How many days of curve a video can have: its age in days plus publish day,
 * capped at the window. A 3-day-old video gets 4 points, not 28 padded ones.
 * Returns 0 when the video was published after the as-of date.
 */
export function daysTracked(ageDays: number, windowDays: number): number {
  if (ageDays < 0) return 0;
  return Math.min(ageDays + 1, windowDays);
}

/**
 * Re-index a day-by-day series onto "days since publish".
 *
 * Input order does not matter. Days the API left out become 0 instead of being
 * dropped, so index n always means "n days after publish" (dropping a gap would
 * quietly compare day 7 of one video with day 9 of another). Rows before the
 * publish date or past `length` are ignored, and rows that land on the same age
 * are summed.
 */
export function alignToAge(rows: DailyPoint[], publishDate: string, length: number): AgeSeries {
  const daily = new Array<number>(Math.max(0, length)).fill(0);
  for (const row of rows) {
    const age = daysBetween(publishDate, row.day);
    if (age < 0 || age >= daily.length) continue;
    daily[age] += row.value;
  }
  const cumulative: number[] = [];
  let running = 0;
  for (const value of daily) {
    running += value;
    cumulative.push(running);
  }
  return { daily, cumulative, total: running };
}

export interface RaceEntry {
  videoId: string;
  title?: string;
  cumulative: number[];
}

export interface Leaderboard {
  /** The oldest age (index into `cumulative`) every tracked video has reached, or null if none. */
  comparableAtDay: number | null;
  leaderboard: Array<{ videoId: string; title?: string; value: number }>;
}

/**
 * Rank videos at the oldest day all of them have reached. Ranking on lifetime
 * totals would favour whichever video is simply older — exactly the comparison
 * this view exists to avoid. Ties keep input order.
 */
export function buildLeaderboard(entries: RaceEntry[]): Leaderboard {
  const tracked = entries.filter((e) => e.cumulative.length > 0);
  if (tracked.length === 0) {
    return { comparableAtDay: null, leaderboard: [] };
  }
  const comparableAtDay = Math.min(...tracked.map((e) => e.cumulative.length - 1));
  const leaderboard = tracked
    .map((e) => ({ videoId: e.videoId, title: e.title, value: e.cumulative[comparableAtDay] ?? 0 }))
    .sort((a, b) => b.value - a.value);
  return { comparableAtDay, leaderboard };
}
