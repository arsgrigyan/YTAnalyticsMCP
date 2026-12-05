import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { dateStringSchema } from "../schemas/dates.js";
import type { AnalyticsService } from "../services/analytics-service.js";
import type { ReachService } from "../services/reach-service.js";
import type { VideoService } from "../services/video-service.js";
import { InvalidDateRangeError } from "../utils/dates.js";
import { toolError, toolResult } from "../utils/errors.js";

const CORE_METRIC_MAP = {
  views: "views",
  watch_time: "estimatedMinutesWatched",
  average_view_duration: "averageViewDuration",
  average_view_percentage: "averageViewPercentage",
  subscribers_gained: "subscribersGained",
  estimated_revenue: "estimatedRevenue",
} as const;

type CoreSortKey = keyof typeof CORE_METRIC_MAP;

// YouTube's Analytics API rejects `sort` on ratio/average metrics for a
// per-video report (confirmed directly against the API — it errors with
// "query is not supported", not a permission issue). These two are ranked
// client-side instead, over a pool of the channel's top videos by views.
const CLIENT_SORTED_KEYS = new Set<CoreSortKey>(["average_view_duration", "average_view_percentage"]);
const RETENTION_POOL_SIZE = 200;

const ALL_SORT_KEYS = [
  "views",
  "watch_time",
  "average_view_duration",
  "average_view_percentage",
  "subscribers_gained",
  "estimated_revenue",
  "impressions",
  "impressions_ctr",
] as const;

const BASE_CORE_METRICS = [
  "views",
  "estimatedMinutesWatched",
  "averageViewDuration",
  "averageViewPercentage",
  "subscribersGained",
];

const CORE_OUTPUT_KEYS: Record<CoreSortKey, string> = {
  views: "views",
  watch_time: "watchTimeHours",
  average_view_duration: "averageViewDurationSeconds",
  average_view_percentage: "averageViewPercentage",
  subscribers_gained: "subscribersGained",
  estimated_revenue: "estimatedRevenue",
};

function formatCoreMetrics(row: Record<string, string | number>): Record<string, number> {
  const out: Record<string, number> = {
    views: Number(row.views ?? 0),
    watchTimeHours: Math.round((Number(row.estimatedMinutesWatched ?? 0) / 60) * 100) / 100,
    averageViewDurationSeconds: Number(row.averageViewDuration ?? 0),
    averageViewPercentage: Number(row.averageViewPercentage ?? 0),
    subscribersGained: Number(row.subscribersGained ?? 0),
  };
  if (row.estimatedRevenue !== undefined) {
    out.estimatedRevenue = Number(row.estimatedRevenue);
  }
  return out;
}

export function registerTopVideosTool(
  server: McpServer,
  analyticsService: AnalyticsService,
  videoService: VideoService,
  reachService: ReachService,
): void {
  server.registerTool(
    "get_top_videos",
    {
      title: "Get Top Videos",
      description:
        "Rank the channel's videos by a chosen metric within a date range: views, watch_time, average_view_duration, average_view_percentage, subscribers_gained, estimated_revenue, impressions, or impressions_ctr. impressions/impressions_ctr come from the async bulk Reach report and may be unavailable if it hasn't produced data yet. average_view_duration/average_view_percentage are ranked over the channel's top 200 videos by views in the range (YouTube's Analytics API doesn't support server-side sorting by these ratio metrics), so an obscure low-view video with high retention could be missed. Returns each video's metadata plus the requested metric and supporting metrics for context.",
      inputSchema: {
        start_date: dateStringSchema,
        end_date: dateStringSchema,
        sort_by: z.enum(ALL_SORT_KEYS),
        limit: z.number().int().positive().max(50).optional(),
        order: z.enum(["asc", "desc"]).optional(),
      },
    },
    async (input) => {
      try {
        const period = { startDate: input.start_date, endDate: input.end_date };
        if (period.startDate > period.endDate) {
          throw new InvalidDateRangeError("start_date must not be after end_date.");
        }
        const limit = input.limit ?? 20;
        const order = input.order ?? "desc";

        let note: string | undefined;
        let entries: Array<{
          videoId: string;
          requestedValue: number | null;
          supportingMetrics: Record<string, number | null>;
        }>;

        if (input.sort_by === "impressions" || input.sort_by === "impressions_ctr") {
          const status = await reachService.sync();
          if (status.reportsPending > 0) {
            note = `${status.reportsPending} reach report(s) could not be downloaded yet (${status.downloadError}), so impressions/CTR may be incomplete. Call again in a minute to continue.`;
          }
          const reachMetric = input.sort_by === "impressions" ? "impressions" : "ctr";
          const top = reachService.getTopVideos(period, reachMetric, order, limit);

          const videoAnalytics = await Promise.all(
            top.map((t) => analyticsService.getVideoAnalytics(t.videoId, period).catch(() => null)),
          );

          entries = top.map((t, i) => {
            const va = videoAnalytics[i];
            const ctrPercent = t.ctr !== null ? Math.round(t.ctr * 10000) / 100 : null;
            return {
              videoId: t.videoId,
              requestedValue: input.sort_by === "impressions" ? t.impressions : ctrPercent,
              supportingMetrics: {
                impressions: t.impressions,
                impressionsCtr: ctrPercent,
                views: va?.views ?? null,
                watchTimeHours: va?.watchTimeHours ?? null,
                averageViewPercentage: va?.averageViewPercentage ?? null,
              },
            };
          });
        } else {
          const sortKey = input.sort_by as CoreSortKey;
          const outputKey = CORE_OUTPUT_KEYS[sortKey];

          if (CLIENT_SORTED_KEYS.has(sortKey)) {
            const pool = await analyticsService.getTopVideosByMetric(
              period,
              BASE_CORE_METRICS,
              "views",
              "desc",
              RETENTION_POOL_SIZE,
            );
            const formattedPool = pool.map((row) => ({
              videoId: String(row.video),
              formatted: formatCoreMetrics(row),
            }));
            formattedPool.sort((a, b) => {
              const diff = a.formatted[outputKey] - b.formatted[outputKey];
              return order === "desc" ? -diff : diff;
            });
            entries = formattedPool.slice(0, limit).map(({ videoId, formatted }) => ({
              videoId,
              requestedValue: formatted[outputKey] ?? null,
              supportingMetrics: formatted,
            }));
          } else {
            const apiMetric = CORE_METRIC_MAP[sortKey];
            const metrics =
              sortKey === "estimated_revenue" ? [...BASE_CORE_METRICS, "estimatedRevenue"] : BASE_CORE_METRICS;

            const rows = await analyticsService.getTopVideosByMetric(period, metrics, apiMetric, order, limit);

            entries = rows.map((row) => {
              const formatted = formatCoreMetrics(row);
              return {
                videoId: String(row.video),
                requestedValue: formatted[outputKey] ?? null,
                supportingMetrics: formatted,
              };
            });
          }
        }

        const metadata = await videoService.getVideosByIds(entries.map((e) => e.videoId));
        const metaById = new Map(metadata.map((v) => [v.id, v]));

        const videos = entries.map((e) => {
          const meta = metaById.get(e.videoId);
          return {
            videoId: e.videoId,
            title: meta?.title ?? null,
            publishedAt: meta?.publishedAt ?? null,
            durationSeconds: meta?.durationSeconds ?? null,
            requestedMetric: { name: input.sort_by, value: e.requestedValue },
            supportingMetrics: e.supportingMetrics,
          };
        });

        return toolResult({ period, sortBy: input.sort_by, order, limit, videos, ...(note ? { note } : {}) });
      } catch (error) {
        if (error instanceof InvalidDateRangeError) {
          return toolError(error.message, "INVALID_DATE_RANGE");
        }
        return toolError(error instanceof Error ? error.message : "Unknown error", "YOUTUBE_API_ERROR");
      }
    },
  );
}
