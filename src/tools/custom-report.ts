import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { dateStringSchema } from "../schemas/dates.js";
import { videoIdSchema } from "../schemas/video.js";
import type { AnalyticsService } from "../services/analytics-service.js";
import { InvalidDateRangeError } from "../utils/dates.js";
import { toolError, toolResult } from "../utils/errors.js";
import { rowsToObjects } from "../utils/reports.js";

const ALLOWED_METRICS = [
  "views",
  "estimatedMinutesWatched",
  "averageViewDuration",
  "averageViewPercentage",
  "subscribersGained",
  "subscribersLost",
  "likes",
  "comments",
  "shares",
  "estimatedRevenue",
] as [string, ...string[]];

const ALLOWED_DIMENSIONS = ["video", "day", "country", "ageGroup", "gender", "insightTrafficSourceType"] as [
  string,
  ...string[],
];

export function registerCustomReportTool(server: McpServer, analyticsService: AnalyticsService): void {
  server.registerTool(
    "run_custom_report",
    {
      title: "Run Custom Report",
      description:
        `Run a custom YouTube Analytics query for anything not covered by the other tools. Metrics are restricted to: ${ALLOWED_METRICS.join(", ")}. Dimensions are restricted to: ${ALLOWED_DIMENSIONS.join(", ")}. Note: impressions/CTR are not queryable this way — use get_impressions_and_ctr instead.`,
      inputSchema: {
        start_date: dateStringSchema,
        end_date: dateStringSchema,
        metrics: z.array(z.enum(ALLOWED_METRICS)).min(1),
        dimensions: z.array(z.enum(ALLOWED_DIMENSIONS)).optional(),
        filters: z
          .object({
            video_id: videoIdSchema.optional(),
            country: z
              .string()
              .regex(/^[A-Z]{2}$/, "country must be a 2-letter uppercase ISO code")
              .optional(),
          })
          .optional(),
        sort: z.string().optional(),
      },
    },
    async (input) => {
      try {
        const period = { startDate: input.start_date, endDate: input.end_date };
        if (period.startDate > period.endDate) {
          throw new InvalidDateRangeError("start_date must not be after end_date.");
        }

        const allowedSortKeys = new Set([...input.metrics, ...(input.dimensions ?? [])]);
        if (input.sort) {
          const bareSort = input.sort.startsWith("-") ? input.sort.slice(1) : input.sort;
          if (!allowedSortKeys.has(bareSort)) {
            return toolError(
              `sort must reference one of the requested metrics or dimensions: ${input.sort}`,
              "INVALID_REQUEST",
            );
          }
        }

        const filterParts: string[] = [];
        if (input.filters?.video_id) filterParts.push(`video==${input.filters.video_id}`);
        if (input.filters?.country) filterParts.push(`country==${input.filters.country}`);

        // Without an explicit currency the API reports revenue in USD.
        const currency = input.metrics.includes("estimatedRevenue") ? analyticsService.revenueCurrency : undefined;
        const data = await analyticsService.query({
          ids: "channel==MINE",
          startDate: period.startDate,
          endDate: period.endDate,
          metrics: input.metrics.join(","),
          ...(input.dimensions ? { dimensions: input.dimensions.join(",") } : {}),
          ...(filterParts.length ? { filters: filterParts.join(";") } : {}),
          ...(input.sort ? { sort: input.sort } : {}),
          ...(currency ? { currency } : {}),
        });

        return toolResult({ period, ...(currency ? { currency } : {}), rows: rowsToObjects(data) });
      } catch (error) {
        if (error instanceof InvalidDateRangeError) {
          return toolError(error.message, "INVALID_REQUEST");
        }
        return toolError(error instanceof Error ? error.message : "Unknown error", "YOUTUBE_API_ERROR");
      }
    },
  );
}
