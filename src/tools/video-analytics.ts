import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { dateStringSchema } from "../schemas/dates.js";
import { videoIdSchema } from "../schemas/video.js";
import type { AnalyticsService } from "../services/analytics-service.js";
import type { VideoService } from "../services/video-service.js";
import { InvalidDateRangeError, pacificDate, resolvePeriod, yesterday } from "../utils/dates.js";
import { toolError, toolResult } from "../utils/errors.js";

export function registerVideoAnalyticsTool(
  server: McpServer,
  analyticsService: AnalyticsService,
  videoService: VideoService,
): void {
  server.registerTool(
    "get_video_analytics",
    {
      title: "Get Video Analytics",
      description:
        "Get in-depth analytics for a single video: views, watch time, retention, subscribers gained/lost, likes/comments/shares, and estimated revenue. Note: impressions/CTR are not included — YouTube only exposes those through bulk CSV reports, not this API. If no date range is given, defaults to the video's publish date through yesterday.",
      inputSchema: {
        video_id: videoIdSchema,
        start_date: dateStringSchema.optional(),
        end_date: dateStringSchema.optional(),
      },
    },
    async (input) => {
      try {
        const video = await videoService.getVideoById(input.video_id);
        if (!video) {
          return toolError(`Video not found: ${input.video_id}`, "NOT_FOUND");
        }

        const period = resolvePeriod({
          start_date: input.start_date ?? pacificDate(video.publishedAt),
          end_date: input.end_date ?? yesterday(),
        });

        const analytics = await analyticsService.getVideoAnalytics(input.video_id, period);

        return toolResult({
          video: {
            id: video.id,
            title: video.title,
            publishedAt: video.publishedAt,
            durationSeconds: video.durationSeconds,
          },
          period,
          analytics,
        });
      } catch (error) {
        if (error instanceof InvalidDateRangeError) {
          return toolError(error.message, "INVALID_DATE_RANGE");
        }
        return toolError(error instanceof Error ? error.message : "Unknown error", "YOUTUBE_API_ERROR");
      }
    },
  );
}
