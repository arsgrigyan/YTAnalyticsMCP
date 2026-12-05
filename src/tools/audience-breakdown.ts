import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { dateStringSchema } from "../schemas/dates.js";
import type { AnalyticsService } from "../services/analytics-service.js";
import { InvalidDateRangeError } from "../utils/dates.js";
import { toolError, toolResult } from "../utils/errors.js";

export function registerAudienceBreakdownTool(server: McpServer, analyticsService: AnalyticsService): void {
  server.registerTool(
    "get_audience_breakdown",
    {
      title: "Get Audience Breakdown",
      description:
        "Break down the channel's audience by country (with views and watch time), or by age group / gender (as a percentage of viewers) for a date range.",
      inputSchema: {
        start_date: dateStringSchema,
        end_date: dateStringSchema,
        breakdown: z.enum(["country", "age_group", "gender"]),
      },
    },
    async (input) => {
      try {
        const period = { startDate: input.start_date, endDate: input.end_date };
        if (period.startDate > period.endDate) {
          throw new InvalidDateRangeError("start_date must not be after end_date.");
        }

        if (input.breakdown === "country") {
          const rows = await analyticsService.getCountryBreakdown(period);
          return toolResult({ dimension: "country", period, rows });
        }

        const apiDimension = input.breakdown === "age_group" ? "ageGroup" : "gender";
        const raw = await analyticsService.getViewerPercentageBreakdown(period, apiDimension);
        const rows = raw.map((row) => ({
          [input.breakdown]: row[apiDimension],
          viewerPercentage: Number(row.viewerPercentage ?? 0),
        }));

        return toolResult({ dimension: input.breakdown, period, rows });
      } catch (error) {
        if (error instanceof InvalidDateRangeError) {
          return toolError(error.message, "INVALID_DATE_RANGE");
        }
        return toolError(error instanceof Error ? error.message : "Unknown error", "YOUTUBE_API_ERROR");
      }
    },
  );
}
