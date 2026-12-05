import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { dateStringSchema } from "../schemas/dates.js";
import type { AnalyticsService } from "../services/analytics-service.js";
import { InvalidDateRangeError } from "../utils/dates.js";
import { toolError, toolResult } from "../utils/errors.js";

function formatRow(row: Record<string, string | number>) {
  return {
    estimatedRevenue: Number(row.estimatedRevenue ?? 0),
    estimatedAdRevenue: Number(row.estimatedAdRevenue ?? 0),
    estimatedRedPartnerRevenue: Number(row.estimatedRedPartnerRevenue ?? 0),
    monetizedPlaybacks: Number(row.monetizedPlaybacks ?? 0),
    playbackBasedCpm: Number(row.playbackBasedCpm ?? 0),
  };
}

export function registerRevenueAnalyticsTool(server: McpServer, analyticsService: AnalyticsService): void {
  server.registerTool(
    "get_revenue_analytics",
    {
      title: "Get Revenue Analytics",
      description:
        "Get estimated revenue and monetization metrics for a date range, as a total, broken down by video, or broken down by day. Fails gracefully with available:false if the channel isn't monetized or revenue data isn't accessible — never fabricates numbers.",
      inputSchema: {
        start_date: dateStringSchema,
        end_date: dateStringSchema,
        breakdown: z.enum(["total", "video", "day"]).optional(),
      },
    },
    async (input) => {
      const period = { startDate: input.start_date, endDate: input.end_date };
      if (period.startDate > period.endDate) {
        return toolError("start_date must not be after end_date.", "INVALID_DATE_RANGE");
      }

      const breakdown = input.breakdown ?? "total";

      try {
        const { rows, currency } = await analyticsService.getRevenueReport(
          period,
          breakdown === "total" ? undefined : breakdown,
        );

        if (breakdown === "total") {
          const row = rows[0] ?? {};
          return toolResult({ available: true, period, currency, ...formatRow(row) });
        }

        const dimensionKey = breakdown === "video" ? "video" : "day";
        const formatted = rows.map((row) => ({
          [dimensionKey === "video" ? "videoId" : "date"]: String(row[dimensionKey]),
          ...formatRow(row),
        }));

        return toolResult({ available: true, period, currency, breakdown, rows: formatted });
      } catch (error) {
        return toolResult({
          available: false,
          reason:
            error instanceof Error
              ? error.message
              : "Revenue metrics are not available for this authenticated channel.",
        });
      }
    },
  );
}
