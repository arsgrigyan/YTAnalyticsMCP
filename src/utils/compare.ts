export interface Change {
  absolute: number;
  percentage: number | null;
  reason?: string;
}

export function change(previous: number, current: number): Change {
  const absolute = Math.round((current - previous) * 100) / 100;
  if (previous === 0) {
    return { absolute, percentage: null, reason: "Previous period value was zero" };
  }
  return { absolute, percentage: Math.round((absolute / previous) * 10000) / 100 };
}
