import type { youtubeAnalytics_v2 } from "googleapis";
import type { Period } from "../utils/dates.js";
import type { DailyPoint, LaunchMetric } from "../utils/launch-race.js";
import { firstRowToObject, rowsToObjects } from "../utils/reports.js";
import type { RetentionMetric } from "../utils/retention.js";

export interface ChannelOverview {
  period: Period;
  views: number;
  watchTimeHours: number;
  averageViewDurationSeconds: number;
  averageViewPercentage: number;
  subscribersGained: number;
  subscribersLost: number;
  netSubscribers: number;
  estimatedRevenue: number | null;
  currency: string | null;
}

export interface VideoAnalytics {
  views: number;
  watchTimeHours: number;
  averageViewDurationSeconds: number;
  averageViewPercentage: number;
  subscribersGained: number;
  subscribersLost: number;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  estimatedRevenue: number | null;
  currency: string | null;
}

export interface DailyMetricRow {
  date: string;
  [metric: string]: string | number;
}

const CHANNEL_OVERVIEW_METRICS = [
  "views",
  "estimatedMinutesWatched",
  "averageViewDuration",
  "averageViewPercentage",
  "subscribersGained",
  "subscribersLost",
];

const VIDEO_ANALYTICS_METRICS = [
  "views",
  "estimatedMinutesWatched",
  "averageViewDuration",
  "averageViewPercentage",
  "subscribersGained",
  "subscribersLost",
  "likes",
  "comments",
  "shares",
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function num(row: Record<string, string | number>, key: string): number {
  return Number(row[key] ?? 0);
}

function numOrNull(row: Record<string, string | number>, key: string): number | null {
  return row[key] !== undefined ? Number(row[key]) : null;
}

export class AnalyticsService {
  constructor(
    private readonly analytics: youtubeAnalytics_v2.Youtubeanalytics,
    private readonly currency: string = "USD",
  ) {}

  /** ISO 4217 code that revenue figures are requested in. */
  get revenueCurrency(): string {
    return this.currency;
  }

  async getChannelOverview(period: Period): Promise<ChannelOverview> {
    const res = await this.analytics.reports.query({
      ids: "channel==MINE",
      startDate: period.startDate,
      endDate: period.endDate,
      metrics: CHANNEL_OVERVIEW_METRICS.join(","),
    });
    const row = firstRowToObject(res.data);
    const subscribersGained = num(row, "subscribersGained");
    const subscribersLost = num(row, "subscribersLost");
    const revenue = await this.tryGetEstimatedRevenue(period);

    return {
      period,
      views: num(row, "views"),
      watchTimeHours: round2(num(row, "estimatedMinutesWatched") / 60),
      averageViewDurationSeconds: num(row, "averageViewDuration"),
      averageViewPercentage: num(row, "averageViewPercentage"),
      subscribersGained,
      subscribersLost,
      netSubscribers: subscribersGained - subscribersLost,
      estimatedRevenue: revenue.value,
      currency: revenue.currency,
    };
  }

  async getVideoAnalytics(videoId: string, period: Period): Promise<VideoAnalytics> {
    const res = await this.analytics.reports.query({
      ids: "channel==MINE",
      startDate: period.startDate,
      endDate: period.endDate,
      metrics: VIDEO_ANALYTICS_METRICS.join(","),
      filters: `video==${videoId}`,
    });
    const row = firstRowToObject(res.data);
    const revenue = await this.tryGetEstimatedRevenue(period, `video==${videoId}`);

    return {
      views: num(row, "views"),
      watchTimeHours: round2(num(row, "estimatedMinutesWatched") / 60),
      averageViewDurationSeconds: num(row, "averageViewDuration"),
      averageViewPercentage: num(row, "averageViewPercentage"),
      subscribersGained: num(row, "subscribersGained"),
      subscribersLost: num(row, "subscribersLost"),
      likes: numOrNull(row, "likes"),
      comments: numOrNull(row, "comments"),
      shares: numOrNull(row, "shares"),
      estimatedRevenue: revenue.value,
      currency: revenue.currency,
    };
  }

  async getTopVideosByMetric(
    period: Period,
    apiMetrics: string[],
    sortMetric: string,
    order: "asc" | "desc",
    limit: number,
  ): Promise<Array<Record<string, string | number>>> {
    const res = await this.analytics.reports.query({
      ids: "channel==MINE",
      startDate: period.startDate,
      endDate: period.endDate,
      metrics: apiMetrics.join(","),
      dimensions: "video",
      sort: `${order === "desc" ? "-" : ""}${sortMetric}`,
      maxResults: limit,
    });
    return rowsToObjects(res.data);
  }

  async getDailyMetrics(period: Period, apiMetrics: string[]): Promise<DailyMetricRow[]> {
    const res = await this.analytics.reports.query({
      ids: "channel==MINE",
      startDate: period.startDate,
      endDate: period.endDate,
      metrics: apiMetrics.join(","),
      dimensions: "day",
      sort: "day",
    });

    return rowsToObjects(res.data).map((row) => {
      const { day, ...rest } = row;
      return { date: String(day), ...rest };
    });
  }

  async getTrafficSources(
    period: Period,
    videoId?: string,
  ): Promise<Array<{ source: string; views: number; watchTimeHours: number }>> {
    const res = await this.analytics.reports.query({
      ids: "channel==MINE",
      startDate: period.startDate,
      endDate: period.endDate,
      metrics: "views,estimatedMinutesWatched",
      dimensions: "insightTrafficSourceType",
      sort: "-views",
      ...(videoId ? { filters: `video==${videoId}` } : {}),
    });

    return rowsToObjects(res.data).map((row) => ({
      source: String(row.insightTrafficSourceType),
      views: Number(row.views ?? 0),
      watchTimeHours: round2(Number(row.estimatedMinutesWatched ?? 0) / 60),
    }));
  }

  async getCountryBreakdown(
    period: Period,
  ): Promise<Array<{ country: string; views: number; watchTimeHours: number }>> {
    const res = await this.analytics.reports.query({
      ids: "channel==MINE",
      startDate: period.startDate,
      endDate: period.endDate,
      metrics: "views,estimatedMinutesWatched",
      dimensions: "country",
      sort: "-views",
    });

    return rowsToObjects(res.data).map((row) => ({
      country: String(row.country),
      views: Number(row.views ?? 0),
      watchTimeHours: round2(Number(row.estimatedMinutesWatched ?? 0) / 60),
    }));
  }

  async getViewerPercentageBreakdown(
    period: Period,
    dimension: "ageGroup" | "gender",
  ): Promise<Array<Record<string, string | number>>> {
    const res = await this.analytics.reports.query({
      ids: "channel==MINE",
      startDate: period.startDate,
      endDate: period.endDate,
      metrics: "viewerPercentage",
      dimensions: dimension,
      sort: `-${dimension}`,
    });
    return rowsToObjects(res.data);
  }

  async getRevenueReport(
    period: Period,
    dimension?: "video" | "day",
  ): Promise<{ rows: Array<Record<string, string | number>>; currency: string }> {
    const currency = this.currency;
    const res = await this.analytics.reports.query({
      ids: "channel==MINE",
      startDate: period.startDate,
      endDate: period.endDate,
      metrics: "estimatedRevenue,estimatedAdRevenue,estimatedRedPartnerRevenue,monetizedPlaybacks,playbackBasedCpm",
      currency,
      ...(dimension ? { dimensions: dimension, sort: dimension === "video" ? "-estimatedRevenue" : dimension } : {}),
    });
    return { rows: rowsToObjects(res.data), currency };
  }

  /**
   * Audience-retention curve for one video: one row per ~1% of runtime.
   * `videoId` must already be validated by `videoIdSchema` (one 11-char ID):
   * the API accepts a comma list here but silently returns only the first
   * video's curve.
   */
  async getAudienceRetention(
    videoId: string,
    period: Period,
    metrics: readonly RetentionMetric[],
  ): Promise<Array<Record<string, string | number>>> {
    const res = await this.analytics.reports.query({
      ids: "channel==MINE",
      startDate: period.startDate,
      endDate: period.endDate,
      metrics: metrics.join(","),
      dimensions: "elapsedVideoTimeRatio",
      filters: `video==${videoId}`,
    });
    return rowsToObjects(res.data);
  }

  /** Day-by-day values of a single metric for one video. */
  async getDailyVideoMetric(videoId: string, period: Period, metric: LaunchMetric): Promise<DailyPoint[]> {
    const res = await this.analytics.reports.query({
      ids: "channel==MINE",
      startDate: period.startDate,
      endDate: period.endDate,
      metrics: metric,
      dimensions: "day",
      filters: `video==${videoId}`,
      sort: "day",
    });
    return rowsToObjects(res.data).map((row) => ({
      day: String(row.day),
      value: Number(row[metric] ?? 0),
    }));
  }

  async query(
    params: youtubeAnalytics_v2.Params$Resource$Reports$Query,
  ): Promise<youtubeAnalytics_v2.Schema$QueryResponse> {
    const res = await this.analytics.reports.query(params);
    return res.data;
  }

  private async tryGetEstimatedRevenue(
    period: Period,
    filters?: string,
  ): Promise<{ value: number | null; currency: string | null }> {
    const currency = this.currency;
    try {
      const res = await this.analytics.reports.query({
        ids: "channel==MINE",
        startDate: period.startDate,
        endDate: period.endDate,
        metrics: "estimatedRevenue",
        currency,
        ...(filters ? { filters } : {}),
      });
      const row = firstRowToObject(res.data);
      const value = row.estimatedRevenue !== undefined ? Number(row.estimatedRevenue) : null;
      return { value, currency: value !== null ? currency : null };
    } catch {
      return { value: null, currency: null };
    }
  }
}
