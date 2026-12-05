import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { dateStringSchema } from "../schemas/dates.js";
import { videoIdSchema } from "../schemas/video.js";
import type { AnalyticsService } from "../services/analytics-service.js";
import type { VideoService } from "../services/video-service.js";
import { addDays, daysBetween, pacificDate, yesterday } from "../utils/dates.js";
import { toolError, toolResult } from "../utils/errors.js";
import {
  alignToAge,
  buildLeaderboard,
  clampWindowDays,
  DEFAULT_WINDOW_DAYS,
  daysTracked,
  LAUNCH_METRICS,
  type RaceEntry,
} from "../utils/launch-race.js";

type VideoResult =
  | { videoId: string; error: string }
  | { videoId: string; title: string; publishedAt: string; ageDays: number; note: string }
  | {
      videoId: string;
      title: string;
      publishedAt: string;
      ageDays: number;
      daysTracked: number;
      total: number;
      daily: number[];
      cumulative: number[];
    };

export function registerCompareVideoLaunchesTool(
  server: McpServer,
  analyticsService: AnalyticsService,
  videoService: VideoService,
): void {
  server.registerTool(
    "compare_video_launches",
    {
      title: "Compare Video Launches",
      description:
        "Compare how 2–10 videos performed after launch, on equal terms: each video's daily numbers are re-indexed to days since its own publish date (Pacific time, as YouTube Analytics counts days), so day 7 of a new video sits next to day 7 of older ones. " +
        "Use it to answer 'is this upload outperforming my recent ones?' — raw totals can't, because an older video has simply had more days to accumulate. " +
        "Returns each video's per-day values (daily, the API's own numbers) and running totals (cumulative), truncated at the video's real age (a 3-day-old video returns 4 points, not padded ones), plus a leaderboard ranking every video at the oldest day all of them have reached. " +
        "metric: views (default) or estimatedMinutesWatched. window_days: days after publish to track, 1–90 (default 28; values outside are clamped). " +
        "as_of_date: treat this date as 'today' (YYYY-MM-DD); defaults to yesterday (Pacific time, the day boundary YouTube Analytics uses) because Analytics data lags. Pass it explicitly for a reproducible comparison. " +
        "Costs one Data API lookup for publish dates plus one Analytics query per video.",
      inputSchema: {
        video_ids: z.array(videoIdSchema).min(2).max(10),
        window_days: z.number().int().optional(),
        metric: z.enum(LAUNCH_METRICS).optional(),
        as_of_date: dateStringSchema.optional(),
      },
    },
    async (input) => {
      try {
        const windowDays = clampWindowDays(input.window_days ?? DEFAULT_WINDOW_DAYS);
        const metric = input.metric ?? "views";
        const asOfDate = input.as_of_date ?? yesterday();

        // Publish dates are the x-axis; without them there is nothing to compute.
        const metadata = await videoService.getVideosByIds(input.video_ids);
        const byId = new Map(metadata.map((v) => [v.id, v]));

        const videos: VideoResult[] = [];
        const raceEntries: RaceEntry[] = [];

        for (const videoId of input.video_ids) {
          const meta = byId.get(videoId);
          if (!meta) {
            videos.push({
              videoId,
              error: "No publish date returned for this ID — check that it exists and belongs to this channel.",
            });
            continue;
          }

          // Analytics days are Pacific time; a UTC date would be a day late for evening (PT) uploads.
          const publishDate = pacificDate(meta.publishedAt);
          const ageDays = daysBetween(publishDate, asOfDate);
          const length = daysTracked(ageDays, windowDays);
          if (length === 0) {
            videos.push({
              videoId,
              title: meta.title,
              publishedAt: meta.publishedAt,
              ageDays,
              note: `Published after as_of_date (${asOfDate}); nothing to measure yet.`,
            });
            continue;
          }

          // Only ask for days that exist: querying past the video's age returns
          // zero rows that would pad the curve into a fake flatline.
          const period = { startDate: publishDate, endDate: addDays(publishDate, length - 1) };
          const points = await analyticsService.getDailyVideoMetric(videoId, period, metric);
          const series = alignToAge(points, publishDate, length);

          videos.push({
            videoId,
            title: meta.title,
            publishedAt: meta.publishedAt,
            ageDays,
            daysTracked: length,
            total: series.total,
            daily: series.daily,
            cumulative: series.cumulative,
          });
          raceEntries.push({ videoId, title: meta.title, cumulative: series.cumulative });
        }

        const { comparableAtDay, leaderboard } = buildLeaderboard(raceEntries);

        return toolResult({
          metric,
          windowDays,
          asOfDate,
          comparableAtDay,
          howToRead:
            "daily[n] is the API's own value for the nth day after that video's publish date (index 0 = publish day). " +
            "cumulative[n] is the running sum of daily[0..n]. leaderboard ranks every video at " +
            `day ${comparableAtDay ?? "n/a"} — the oldest age all of them have reached.`,
          // Named so nothing this server calculated is mistaken for a figure YouTube reported.
          computedFields: ["cumulative", "total", "ageDays", "daysTracked", "comparableAtDay", "leaderboard"],
          leaderboard,
          videos,
        });
      } catch (error) {
        return toolError(error instanceof Error ? error.message : "Unknown error", "YOUTUBE_API_ERROR");
      }
    },
  );
}
