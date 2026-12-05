import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { dateStringSchema } from "../schemas/dates.js";
import { videoIdSchema } from "../schemas/video.js";
import type { AnalyticsService } from "../services/analytics-service.js";
import { InvalidDateRangeError } from "../utils/dates.js";
import { toolError, toolResult } from "../utils/errors.js";

const TRAFFIC_SOURCE_LABELS: Record<string, string> = {
  ADVERTISING: "Advertising",
  ANNOTATION: "Annotations",
  CAMPAIGN_CARD: "Campaign card",
  END_SCREEN: "End screens",
  EXT_URL: "External sources",
  HASHTAGS: "Hashtags",
  LIVE_REDIRECT: "Live redirect",
  NOTIFICATION: "Notifications",
  NO_LINK_EMBEDDED: "Embedded player (no link)",
  NO_LINK_OTHER: "Other YouTube apps (no link)",
  PLAYLIST: "Playlist",
  PRODUCT_PAGE: "Product page",
  PROMOTED: "Promoted content",
  RELATED_VIDEO: "Suggested videos",
  SHORTS: "Shorts feed",
  SOUND_PAGE: "Sound page",
  SUBSCRIBER: "Subscriptions feed",
  YT_CHANNEL: "Channel page",
  YT_OTHER_PAGE: "Other YouTube pages",
  YT_PLAYLIST_PAGE: "Playlist page",
  YT_SEARCH: "YouTube search",
  YT_BROWSE: "Home & browse features",
};

export function registerTrafficSourcesTool(server: McpServer, analyticsService: AnalyticsService): void {
  server.registerTool(
    "get_traffic_sources",
    {
      title: "Get Traffic Sources",
      description:
        "Break down views and watch time by traffic source (YouTube search, suggested videos, Shorts feed, external sites, etc.) for a date range, either channel-wide or for a single video.",
      inputSchema: {
        start_date: dateStringSchema,
        end_date: dateStringSchema,
        video_id: videoIdSchema.optional(),
      },
    },
    async (input) => {
      try {
        const period = { startDate: input.start_date, endDate: input.end_date };
        if (period.startDate > period.endDate) {
          throw new InvalidDateRangeError("start_date must not be after end_date.");
        }

        const raw = await analyticsService.getTrafficSources(period, input.video_id);
        const trafficSources = raw.map((r) => ({
          source: r.source,
          label: TRAFFIC_SOURCE_LABELS[r.source] ?? r.source,
          views: r.views,
          watchTimeHours: r.watchTimeHours,
        }));

        return toolResult({ period, videoId: input.video_id ?? null, trafficSources });
      } catch (error) {
        if (error instanceof InvalidDateRangeError) {
          return toolError(error.message, "INVALID_DATE_RANGE");
        }
        return toolError(error instanceof Error ? error.message : "Unknown error", "YOUTUBE_API_ERROR");
      }
    },
  );
}
