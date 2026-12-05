import type { youtubeAnalytics_v2 } from "googleapis";

type ReportRow = Record<string, string | number>;

export function firstRowToObject(data: youtubeAnalytics_v2.Schema$QueryResponse): ReportRow {
  const row = data.rows?.[0];
  if (!row) return {};

  const headers = data.columnHeaders ?? [];
  const obj: ReportRow = {};
  headers.forEach((h, i) => {
    if (h.name) obj[h.name] = row[i];
  });
  return obj;
}

export function rowsToObjects(data: youtubeAnalytics_v2.Schema$QueryResponse): ReportRow[] {
  const headers = data.columnHeaders ?? [];
  return (data.rows ?? []).map((row) => {
    const obj: ReportRow = {};
    headers.forEach((h, i) => {
      if (h.name) obj[h.name] = row[i];
    });
    return obj;
  });
}
