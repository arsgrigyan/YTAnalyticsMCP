import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { dateStringSchema, presetSchema } from "../schemas/dates.js";
import type { AnalyticsService } from "../services/analytics-service.js";
import { InvalidDateRangeError, resolvePeriod } from "../utils/dates.js";
import { toolError, toolResult } from "../utils/errors.js";

export function registerChannelOverviewTool(server: McpServer, analyticsService: AnalyticsService): void {
  server.registerTool(
    "get_channel_overview",
    {
      title: "Get Channel Overview",
      description:
        "Get a consolidated overview of the YouTube channel's performance for a date range: views, watch time, average view duration/percentage, subscribers gained/lost, and estimated revenue (when available). Note: impressions/CTR are not included — YouTube only exposes those through bulk CSV reports, not this API. Use either start_date+end_date or preset, never both. Defaults to the last 28 days.",
      inputSchema: {
        start_date: dateStringSchema.optional(),
        end_date: dateStringSchema.optional(),
        preset: presetSchema.optional(),
      },
    },
    async (input) => {
      try {
        const period = resolvePeriod(input);
        const overview = await analyticsService.getChannelOverview(period);
        return toolResult(overview);
      } catch (error) {
        if (error instanceof InvalidDateRangeError) {
          return toolError(error.message, "INVALID_DATE_RANGE");
        }
        return toolError(error instanceof Error ? error.message : "Unknown error", "YOUTUBE_API_ERROR");
      }
    },
  );
}
