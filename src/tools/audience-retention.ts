import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { dateStringSchema } from "../schemas/dates.js";
import { videoIdSchema } from "../schemas/video.js";
import type { AnalyticsService } from "../services/analytics-service.js";
import type { VideoService } from "../services/video-service.js";
import { InvalidDateRangeError, pacificDate, resolvePeriod, yesterday } from "../utils/dates.js";
import { toolError, toolResult } from "../utils/errors.js";
import {
  DEFAULT_SAMPLE_EVERY,
  EMPTY_RETENTION_NOTE,
  RETENTION_METRICS,
  RETENTION_READING_NOTE,
  sampleCurve,
} from "../utils/retention.js";

export function registerAudienceRetentionTool(
  server: McpServer,
  analyticsService: AnalyticsService,
  videoService: VideoService,
): void {
  server.registerTool(
    "get_audience_retention",
    {
      title: "Get Audience Retention",
      description:
        "Get the audience-retention curve for ONE video: how many viewers are still watching at each point of its runtime. " +
        "Use it to find drop-off points (an intro that loses people, a mid-video dip). " +
        "Each curve point has elapsedVideoTimeRatio (fraction of the video elapsed, 0.01 = 1%; multiply by the returned durationSeconds for a timestamp) plus the selected metrics: " +
        "audienceWatchRatio = the share of viewers still watching at that point, relative to the number who started (0.6 = 60% still watching); values above 1.0 are possible, usually near the start, when viewers rewind and rewatch that segment. " +
        "relativeRetentionPerformance = how this video's retention at that point compares with all YouTube videos of similar length, on a 0–1 scale where 0.5 is median, above 0.5 is better than typical and below is worse. " +
        "metrics defaults to both. The API returns ~100 points (one per 1% of runtime); sample_every returns every Nth point to keep the response small (default 5 ≈ 20 points; pass 1 for the full curve). " +
        "Exactly one video ID per call (the API silently reports only the first of a list, so lists are rejected). " +
        "If no date range is given, defaults to the video's publish date through yesterday. " +
        "YouTube withholds retention for videos below a watch-time threshold; in that case the curve is empty and a note explains why.",
      inputSchema: {
        video_id: videoIdSchema,
        start_date: dateStringSchema.optional(),
        end_date: dateStringSchema.optional(),
        metrics: z.array(z.enum(RETENTION_METRICS)).min(1).optional(),
        sample_every: z.number().int().optional(),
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

        const metrics = input.metrics ?? [...RETENTION_METRICS];
        const rows = await analyticsService.getAudienceRetention(input.video_id, period, metrics);
        const sampled = sampleCurve(rows, input.sample_every ?? DEFAULT_SAMPLE_EVERY);

        return toolResult({
          video: {
            id: video.id,
            title: video.title,
            publishedAt: video.publishedAt,
            durationSeconds: video.durationSeconds,
          },
          period,
          metrics,
          pointsAvailable: sampled.pointsAvailable,
          sampleEvery: sampled.sampleEvery,
          pointsReturned: sampled.pointsReturned,
          note: sampled.pointsAvailable === 0 ? EMPTY_RETENTION_NOTE : RETENTION_READING_NOTE,
          curve: sampled.curve,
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
