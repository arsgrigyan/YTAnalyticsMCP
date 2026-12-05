import type { OAuth2Client } from "google-auth-library";
import type { youtubereporting_v1 } from "googleapis";
import { emptyReachCache, loadReachCache, saveReachCache, type ReachCacheFile } from "../cache/reach-cache.js";
import type { Period } from "../utils/dates.js";
import { parseCsv } from "../utils/csv.js";

const REPORT_TYPE_ID = "channel_reach_basic_a1";
const JOB_NAME = "youtube-analytics-mcp-reach-basic";

export interface ReachSyncStatus {
  jobId: string;
  jobCreatedThisSync: boolean;
  reportsIngestedThisSync: number;
  /** Reports still to download because one failed (e.g. Google rate limiting); retried on the next sync. */
  reportsPending: number;
  downloadError: string | null;
  earliestDate: string | null;
  latestDate: string | null;
}

export interface AggregatedReach {
  impressions: number;
  ctr: number | null;
}

export class ReachService {
  constructor(
    private readonly reporting: youtubereporting_v1.Youtubereporting,
    private readonly authClient: OAuth2Client,
    /** ID of the signed-in channel; cached data from any other channel is discarded. */
    private readonly getChannelId: () => Promise<string>,
  ) {}

  async sync(): Promise<ReachSyncStatus> {
    const channelId = await this.getChannelId();
    let cache = loadReachCache();
    if (cache.channelId !== channelId) {
      // Signed in to a different channel (or a cache from an older version):
      // its job and numbers don't belong to this channel.
      cache = emptyReachCache(channelId);
    }
    const jobCreatedThisSync = !cache.jobId;
    const jobId = await this.ensureJob(cache);

    const reports: youtubereporting_v1.Schema$Report[] = [];
    let pageToken: string | undefined;
    do {
      const res = await this.reporting.jobs.reports.list({
        jobId,
        ...(cache.lastSyncTime ? { createdAfter: cache.lastSyncTime } : {}),
        ...(pageToken ? { pageToken } : {}),
      });
      reports.push(...(res.data.reports ?? []));
      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken);

    // Oldest first, so a newer report for the same day (a correction or
    // backfill) overwrites the older one, and lastSyncTime only moves forward.
    reports.sort((a, b) => (a.createTime ?? "").localeCompare(b.createTime ?? ""));

    const downloadable = reports.filter((report) => report.downloadUrl);
    let ingested = 0;
    let downloadError: string | null = null;
    try {
      for (const report of downloadable) {
        try {
          await this.ingestReport(report.downloadUrl!, cache);
        } catch (error) {
          // Keep what was ingested; the rest is retried on the next sync.
          downloadError = error instanceof Error ? error.message : String(error);
          break;
        }
        ingested += 1;
        if (report.createTime && (!cache.lastSyncTime || report.createTime > cache.lastSyncTime)) {
          cache.lastSyncTime = report.createTime;
        }
      }
    } finally {
      saveReachCache(cache);
    }

    const dates = Object.keys(cache.byDate).sort();
    return {
      jobId,
      jobCreatedThisSync,
      reportsIngestedThisSync: ingested,
      reportsPending: downloadable.length - ingested,
      downloadError,
      earliestDate: dates[0] ?? null,
      latestDate: dates[dates.length - 1] ?? null,
    };
  }

  getChannelReach(period: Period): AggregatedReach {
    const cache = loadReachCache();
    return aggregate(cache, period);
  }

  getVideoReach(videoId: string, period: Period): AggregatedReach {
    const cache = loadReachCache();
    return aggregate(cache, period, videoId);
  }

  getTopVideos(
    period: Period,
    metric: "impressions" | "ctr",
    order: "asc" | "desc",
    limit: number,
  ): Array<{ videoId: string; impressions: number; ctr: number | null }> {
    const cache = loadReachCache();
    const totals = new Map<string, { impressions: number; clicks: number }>();

    for (const [date, videos] of Object.entries(cache.byDate)) {
      if (date < period.startDate || date > period.endDate) continue;

      for (const [videoId, metrics] of Object.entries(videos)) {
        const entry = totals.get(videoId) ?? { impressions: 0, clicks: 0 };
        entry.impressions += metrics.impressions;
        entry.clicks += metrics.impressions * metrics.ctr;
        totals.set(videoId, entry);
      }
    }

    const rows = Array.from(totals.entries()).map(([videoId, t]) => ({
      videoId,
      impressions: t.impressions,
      ctr: t.impressions > 0 ? t.clicks / t.impressions : null,
    }));

    rows.sort((a, b) => {
      const av = metric === "impressions" ? a.impressions : (a.ctr ?? -1);
      const bv = metric === "impressions" ? b.impressions : (b.ctr ?? -1);
      return order === "desc" ? bv - av : av - bv;
    });

    return rows.slice(0, limit);
  }

  private async ensureJob(cache: ReachCacheFile): Promise<string> {
    if (cache.jobId) {
      return cache.jobId;
    }

    const existing = await this.reporting.jobs.list({});
    const found = existing.data.jobs?.find((j) => j.reportTypeId === REPORT_TYPE_ID);
    if (found?.id) {
      cache.jobId = found.id;
      return found.id;
    }

    const created = await this.reporting.jobs.create({
      requestBody: { reportTypeId: REPORT_TYPE_ID, name: JOB_NAME },
    });
    if (!created.data.id) {
      throw new Error("Failed to create the YouTube reach report job.");
    }
    cache.jobId = created.data.id;
    return created.data.id;
  }

  private async ingestReport(downloadUrl: string, cache: ReachCacheFile): Promise<void> {
    // Defense-in-depth: never send the OAuth bearer token to a host other than
    // Google's own API domain, even though downloadUrl comes from an
    // authenticated Google API response rather than user input.
    const host = new URL(downloadUrl).hostname;
    if (host !== "googleapis.com" && !host.endsWith(".googleapis.com")) {
      throw new Error(`Refusing to fetch reach report from untrusted host: ${host}`);
    }

    const accessToken = await this.authClient.getAccessToken();
    if (!accessToken.token) {
      throw new Error("Could not obtain an access token to download the reach report.");
    }

    const response = await fetch(downloadUrl, {
      headers: { Authorization: `Bearer ${accessToken.token}` },
    });
    if (!response.ok) {
      throw new Error(`Failed to download reach report: ${response.status} ${response.statusText}`);
    }

    const [header, ...rows] = parseCsv(await response.text());
    if (!header) return;

    const dateIdx = header.indexOf("date");
    const videoIdx = header.indexOf("video_id");
    const impressionsIdx = header.indexOf("video_thumbnail_impressions");
    const ctrIdx = header.indexOf("video_thumbnail_impressions_ctr");
    if (dateIdx === -1 || videoIdx === -1 || impressionsIdx === -1 || ctrIdx === -1) return;

    for (const row of rows) {
      const date = toIsoDate(row[dateIdx]);
      const videoId = row[videoIdx];
      if (!date || !videoId) continue;

      cache.byDate[date] ??= {};
      cache.byDate[date][videoId] = {
        impressions: Number(row[impressionsIdx] ?? 0),
        ctr: Number(row[ctrIdx] ?? 0),
      };
    }
  }
}

/** Reach reports write dates as YYYYMMDD; periods and the cache use YYYY-MM-DD. */
export function toIsoDate(value: string | undefined): string | undefined {
  const compact = value?.trim().match(/^(\d{4})(\d{2})(\d{2})$/);
  return compact ? `${compact[1]}-${compact[2]}-${compact[3]}` : value?.trim();
}

function aggregate(cache: ReachCacheFile, period: Period, videoId?: string): AggregatedReach {
  let impressions = 0;
  let clicks = 0;

  for (const [date, videos] of Object.entries(cache.byDate)) {
    if (date < period.startDate || date > period.endDate) continue;

    for (const [id, metrics] of Object.entries(videos)) {
      if (videoId && id !== videoId) continue;
      impressions += metrics.impressions;
      clicks += metrics.impressions * metrics.ctr;
    }
  }

  return {
    impressions,
    ctr: impressions > 0 ? Math.round((clicks / impressions) * 10000) / 10000 : null,
  };
}
