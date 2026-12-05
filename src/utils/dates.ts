export interface Period {
  startDate: string;
  endDate: string;
}

const PRESET_DAYS = {
  last_7_days: 7,
  last_28_days: 28,
  last_90_days: 90,
  last_365_days: 365,
} as const;

export type Preset = keyof typeof PRESET_DAYS;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return formatDate(d);
}

// YouTube Analytics counts days from midnight to midnight Pacific time, so
// "which day" questions (yesterday, a video's publish day) use that zone.
const PACIFIC_DATE = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The calendar date (YYYY-MM-DD) in Pacific time of an instant, e.g. a video's publishedAt. */
export function pacificDate(instant: Date | string): string {
  const parts = Object.fromEntries(PACIFIC_DATE.formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** The last complete day in YouTube Analytics' calendar: yesterday, Pacific time. */
export function yesterday(now: Date = new Date()): string {
  return addDays(pacificDate(now), -1);
}

/**
 * Whole days from `earlier` to `later` (both YYYY-MM-DD), negative if `later`
 * comes first. Parsed as UTC midnight so the result never depends on the
 * machine's timezone or on a DST change inside the range.
 */
export function daysBetween(earlier: string, later: string): number {
  const a = Date.parse(`${earlier}T00:00:00Z`);
  const b = Date.parse(`${later}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export function periodFromPreset(preset: Preset): Period {
  const endDate = yesterday();
  const startDate = addDays(endDate, -(PRESET_DAYS[preset] - 1));
  return { startDate, endDate };
}

export class InvalidDateRangeError extends Error {}

export interface PeriodInput {
  start_date?: string;
  end_date?: string;
  preset?: Preset;
}

export function resolvePeriod(input: PeriodInput, defaultPreset: Preset = "last_28_days"): Period {
  const hasExplicitDates = input.start_date !== undefined || input.end_date !== undefined;

  if (hasExplicitDates && input.preset) {
    throw new InvalidDateRangeError("Provide either start_date/end_date or preset, not both.");
  }

  if (hasExplicitDates) {
    if (!input.start_date || !input.end_date) {
      throw new InvalidDateRangeError("Both start_date and end_date are required when using explicit dates.");
    }
    if (input.start_date > input.end_date) {
      throw new InvalidDateRangeError("start_date must not be after end_date.");
    }
    if (input.end_date > yesterday()) {
      throw new InvalidDateRangeError("end_date cannot be in the future (YouTube Analytics data lags by one day).");
    }
    return { startDate: input.start_date, endDate: input.end_date };
  }

  return periodFromPreset(input.preset ?? defaultPreset);
}
