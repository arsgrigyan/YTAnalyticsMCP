import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { dateStringSchema } from "../schemas/dates.js";
import type { AnalyticsService } from "../services/analytics-service.js";
import { InvalidDateRangeError, type Period } from "../utils/dates.js";
import { toolError, toolResult } from "../utils/errors.js";

const METRIC_MAP = {
  views: { api: "views", output: "views" },
  watch_time: { api: "estimatedMinutesWatched", output: "watchTimeHours" },
  subscribers_gained: { api: "subscribersGained", output: "subscribersGained" },
  estimated_revenue: { api: "estimatedRevenue", output: "estimatedRevenue" },
} as const;

type MetricKey = keyof typeof METRIC_MAP;
const METRIC_KEYS = Object.keys(METRIC_MAP) as [MetricKey, ...MetricKey[]];
const DEFAULT_METRICS: MetricKey[] = ["views", "watch_time", "subscribers_gained"];

export function registerDailyPerformanceTool(server: McpServer, analyticsService: AnalyticsService): void {
  server.registerTool(
    "get_daily_performance",
    {
      title: "Get Daily Performance",
      description:
        "Get a day-by-day time series of channel performance for a date range. Choose which metrics to include from: views, watch_time, subscribers_gained, estimated_revenue. Defaults to views, watch_time, subscribers_gained.",
      inputSchema: {
        start_date: dateStringSchema,
        end_date: dateStringSchema,
        metrics: z.array(z.enum(METRIC_KEYS)).optional(),
      },
    },
    async (input) => {
      try {
        const period: Period = { startDate: input.start_date, endDate: input.end_date };
        if (period.startDate > period.endDate) {
          throw new InvalidDateRangeError("start_date must not be after end_date.");
        }

        const selected = input.metrics && input.metrics.length > 0 ? input.metrics : DEFAULT_METRICS;
        const apiMetrics = selected.map((m) => METRIC_MAP[m].api);

        const rawRows = await analyticsService.getDailyMetrics(period, apiMetrics);

        const rows = rawRows.map((row) => {
          const out: Record<string, string | number> = { date: row.date };
          for (const key of selected) {
            const { api, output } = METRIC_MAP[key];
            const value = Number(row[api] ?? 0);
            out[output] = output === "watchTimeHours" ? Math.round((value / 60) * 100) / 100 : value;
          }
          return out;
        });

        return toolResult({ period, rows });
      } catch (error) {
        if (error instanceof InvalidDateRangeError) {
          return toolError(error.message, "INVALID_DATE_RANGE");
        }
        return toolError(error instanceof Error ? error.message : "Unknown error", "YOUTUBE_API_ERROR");
      }
    },
  );
}
