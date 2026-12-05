import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { dateStringSchema } from "../schemas/dates.js";
import type { VideoService } from "../services/video-service.js";
import { toolError, toolResult } from "../utils/errors.js";

export function registerListVideosTool(
  server: McpServer,
  videoService: VideoService,
  getUploadsPlaylistId: () => Promise<string>,
): void {
  server.registerTool(
    "list_videos",
    {
      title: "List Videos",
      description:
        "List the channel's uploaded videos with metadata (title, publish date, duration, thumbnail, tags), most recent first. Filter by publish date range and/or video type (long_form vs. short, using YouTube's 3-minute Shorts cutoff).",
      inputSchema: {
        limit: z.number().int().positive().max(200).optional(),
        published_after: dateStringSchema.optional(),
        published_before: dateStringSchema.optional(),
        type: z.enum(["all", "long_form", "short"]).optional(),
      },
    },
    async (input) => {
      try {
        const result = await videoService.listVideos(await getUploadsPlaylistId(), {
          limit: input.limit,
          publishedAfter: input.published_after,
          publishedBefore: input.published_before,
          type: input.type,
        });
        return toolResult({
          videos: result.videos,
          ...(result.complete
            ? {}
            : {
                note: `Checked the ${result.scanned} most recent uploads only; older ones weren't searched. Set published_after (and published_before) to search an older period.`,
              }),
        });
      } catch (error) {
        return toolError(error instanceof Error ? error.message : "Unknown error", "YOUTUBE_API_ERROR");
      }
    },
  );
}
