import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { dateStringSchema } from "../schemas/dates.js";
import { videoIdSchema } from "../schemas/video.js";
import type { ReachService } from "../services/reach-service.js";
import { InvalidDateRangeError } from "../utils/dates.js";
import { toolError, toolResult } from "../utils/errors.js";

export function registerImpressionsAndCtrTool(server: McpServer, reachService: ReachService): void {
  server.registerTool(
    "get_impressions_and_ctr",
    {
      title: "Get Impressions and CTR",
      description:
        "Get thumbnail impressions and click-through rate (CTR, as a percentage) for the channel or a single video, for a date range. IMPORTANT: this comes from YouTube's asynchronous bulk 'Reach report' job, not the regular Analytics API — data can lag several days behind today, and right after first setup there may be no data yet (check dataCoverage/note in the response). Provide video_id to scope to one video; omit it for the whole channel.",
      inputSchema: {
        start_date: dateStringSchema,
        end_date: dateStringSchema,
        video_id: videoIdSchema.optional(),
      },
    },
    async (input) => {
      try {
        if (input.start_date > input.end_date) {
          throw new InvalidDateRangeError("start_date must not be after end_date.");
        }

        const status = await reachService.sync();
        const period = { startDate: input.start_date, endDate: input.end_date };
        const reach = input.video_id
          ? reachService.getVideoReach(input.video_id, period)
          : reachService.getChannelReach(period);

        return toolResult({
          period,
          videoId: input.video_id ?? null,
          impressions: reach.impressions,
          impressionsCtr: reach.ctr !== null ? Math.round(reach.ctr * 10000) / 100 : null,
          dataCoverage: {
            earliestDate: status.earliestDate,
            latestDate: status.latestDate,
          },
          note:
            status.reportsPending > 0
              ? `${status.reportsPending} report(s) could not be downloaded yet (${status.downloadError}), so these totals may be incomplete. Call again in a minute to continue; data already downloaded is kept.`
              : status.earliestDate === null
                ? "No reach data ingested yet. The bulk report job was just created (or has no reports available yet) — YouTube typically takes 24-48h to produce the first report. Try again later."
                : undefined,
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
