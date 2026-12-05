import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { dateStringSchema } from "../schemas/dates.js";
import type { AnalyticsService, ChannelOverview } from "../services/analytics-service.js";
import { change, type Change } from "../utils/compare.js";
import { InvalidDateRangeError } from "../utils/dates.js";
import { toolError, toolResult } from "../utils/errors.js";

const periodSchema = z.object({
  start_date: dateStringSchema,
  end_date: dateStringSchema,
});

export function registerComparePeriodsTool(server: McpServer, analyticsService: AnalyticsService): void {
  server.registerTool(
    "compare_periods",
    {
      title: "Compare Periods",
      description:
        "Compare channel performance between two date ranges (e.g. last 28 days vs. the 28 days before that): views, watch time, and net subscribers, with absolute and percentage change for each.",
      inputSchema: {
        period_a: periodSchema,
        period_b: periodSchema,
      },
    },
    async (input) => {
      try {
        for (const p of [input.period_a, input.period_b]) {
          if (p.start_date > p.end_date) {
            throw new InvalidDateRangeError("start_date must not be after end_date.");
          }
        }

        const [overviewA, overviewB] = await Promise.all([
          analyticsService.getChannelOverview({ startDate: input.period_a.start_date, endDate: input.period_a.end_date }),
          analyticsService.getChannelOverview({ startDate: input.period_b.start_date, endDate: input.period_b.end_date }),
        ]);

        const changes: Record<string, Change> = {
          views: change(overviewA.views, overviewB.views),
          watchTime: change(overviewA.watchTimeHours, overviewB.watchTimeHours),
          subscribers: change(overviewA.netSubscribers, overviewB.netSubscribers),
        };

        if (overviewA.estimatedRevenue !== null && overviewB.estimatedRevenue !== null) {
          changes.estimatedRevenue = change(overviewA.estimatedRevenue, overviewB.estimatedRevenue);
        }

        return toolResult({
          periodA: overviewA satisfies ChannelOverview,
          periodB: overviewB satisfies ChannelOverview,
          changes,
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
