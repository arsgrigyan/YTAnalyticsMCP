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

type Period = z.infer<typeof periodSchema>;

export interface ComparePeriodsInput {
  current_period: Period;
  previous_period: Period;
}

export interface ComparePeriodsResult {
  comparison: string;
  current: ChannelOverview;
  previous: ChannelOverview;
  changes: Record<string, Change>;
}

/** Changes are always current relative to previous: growth is positive. */
export async function comparePeriods(
  analyticsService: Pick<AnalyticsService, "getChannelOverview">,
  input: ComparePeriodsInput,
): Promise<ComparePeriodsResult> {
  const { current_period: cur, previous_period: prev } = input;
  for (const p of [cur, prev]) {
    if (p.start_date > p.end_date) {
      throw new InvalidDateRangeError("start_date must not be after end_date.");
    }
  }

  const [current, previous] = await Promise.all([
    analyticsService.getChannelOverview({ startDate: cur.start_date, endDate: cur.end_date }),
    analyticsService.getChannelOverview({ startDate: prev.start_date, endDate: prev.end_date }),
  ]);

  const changes: Record<string, Change> = {
    views: change(previous.views, current.views),
    watchTime: change(previous.watchTimeHours, current.watchTimeHours),
    subscribers: change(previous.netSubscribers, current.netSubscribers),
  };
  if (current.estimatedRevenue !== null && previous.estimatedRevenue !== null) {
    changes.estimatedRevenue = change(previous.estimatedRevenue, current.estimatedRevenue);
  }

  return {
    comparison: `Change from ${prev.start_date}–${prev.end_date} (previous) to ${cur.start_date}–${cur.end_date} (current). Positive means the current period is higher.`,
    current,
    previous,
    changes,
  };
}

export function registerComparePeriodsTool(server: McpServer, analyticsService: AnalyticsService): void {
  server.registerTool(
    "compare_periods",
    {
      title: "Compare Periods",
      description:
        "Compare channel performance between two date ranges: views, watch time, net subscribers (and revenue when available), with the absolute and percentage change from previous_period to current_period. Put the period being judged in current_period and the one it is measured against in previous_period, e.g. this month vs. last month: positive means growth.",
      inputSchema: {
        current_period: periodSchema.describe("The period being judged, usually the more recent one (e.g. this month)."),
        previous_period: periodSchema.describe("The baseline it is compared against (e.g. last month)."),
      },
    },
    async (input) => {
      try {
        return toolResult(await comparePeriods(analyticsService, input));
      } catch (error) {
        if (error instanceof InvalidDateRangeError) {
          return toolError(error.message, "INVALID_DATE_RANGE");
        }
        return toolError(error instanceof Error ? error.message : "Unknown error", "YOUTUBE_API_ERROR");
      }
    },
  );
}
