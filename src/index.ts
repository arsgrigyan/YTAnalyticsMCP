import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createSessionClient, isSignedIn, syncSessionWithDisk } from "./auth/oauth.js";
import { createYoutubeAnalyticsClient } from "./clients/youtube-analytics-client.js";
import { createYoutubeDataClient } from "./clients/youtube-data-client.js";
import { createYoutubeReportingClient } from "./clients/youtube-reporting-client.js";
import { credentialsConfigured, env, MISSING_CREDENTIALS_MESSAGE } from "./config/env.js";
import { AnalyticsService } from "./services/analytics-service.js";
import { type Channel, ChannelService } from "./services/channel-service.js";
import { ReachService } from "./services/reach-service.js";
import { VideoService } from "./services/video-service.js";
import { registerAudienceBreakdownTool } from "./tools/audience-breakdown.js";
import { registerAudienceRetentionTool } from "./tools/audience-retention.js";
import { registerChannelOverviewTool } from "./tools/channel-overview.js";
import { registerComparePeriodsTool } from "./tools/compare-periods.js";
import { registerCompareVideoLaunchesTool } from "./tools/compare-video-launches.js";
import { registerCustomReportTool } from "./tools/custom-report.js";
import { registerDailyPerformanceTool } from "./tools/daily-performance.js";
import { registerImpressionsAndCtrTool } from "./tools/impressions-and-ctr.js";
import { registerListVideosTool } from "./tools/list-videos.js";
import { registerRevenueAnalyticsTool } from "./tools/revenue-analytics.js";
import { registerSignInTool } from "./tools/sign-in.js";
import { registerTopVideosTool } from "./tools/top-videos.js";
import { registerTrafficSourcesTool } from "./tools/traffic-sources.js";
import { registerVideoAnalyticsTool } from "./tools/video-analytics.js";
import { toolError } from "./utils/errors.js";

const VERSION = "0.1.0";

const server = new McpServer({
  name: "youtube-analytics-mcp",
  version: VERSION,
});

// The server starts even before credentials are configured or anyone has
// signed in, so Claude can list the tools and guide the user through sign_in.
const session = createSessionClient();

const youtube = createYoutubeDataClient(session);
const youtubeAnalytics = createYoutubeAnalyticsClient(session);
const youtubeReporting = createYoutubeReportingClient(session);

const channelService = new ChannelService(youtube);
const videoService = new VideoService(youtube);
const analyticsService = new AnalyticsService(youtubeAnalytics, env.revenueCurrency);

// The signed-in channel, looked up once and forgotten when the sign-in changes.
let channelLookup: Promise<Channel> | null = null;
const channel = {
  get: (): Promise<Channel> =>
    (channelLookup ??= channelService.getAuthenticatedChannel().catch((error: unknown) => {
      channelLookup = null;
      throw error;
    })),
  reset: (): void => {
    channelLookup = null;
  },
  /** Pick up a sign-in, sign-out or channel switch made in another Claude window. */
  sync: (): void => {
    if (syncSessionWithDisk(session)) channelLookup = null;
  },
};

const reachService = new ReachService(youtubeReporting, session, async () => (await channel.get()).id);

server.registerTool(
  "health_check",
  {
    title: "Health Check",
    description:
      "Returns the server's status and version, whether Google credentials are configured, and whether a YouTube account is signed in. Use it to verify the server is running and reachable.",
    inputSchema: {},
  },
  async () => {
    channel.sync();
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            status: "ok",
            version: VERSION,
            credentialsConfigured: credentialsConfigured(),
            signedIn: isSignedIn(session),
          }),
        },
      ],
    };
  },
);

registerSignInTool(server, session, channel);

// Every analytics tool below first checks that credentials are configured and
// that a YouTube account is signed in, and otherwise explains what to do.
type ToolCallback = (...args: unknown[]) => unknown;
const analyticsServer = new Proxy(server, {
  get(target, property, receiver) {
    if (property !== "registerTool") {
      return Reflect.get(target, property, receiver);
    }
    return (name: string, config: unknown, callback: ToolCallback) =>
      target.registerTool(name, config as never, (async (...args: unknown[]) => {
        if (!credentialsConfigured()) {
          return toolError(MISSING_CREDENTIALS_MESSAGE, "MISSING_CREDENTIALS");
        }
        channel.sync();
        if (!isSignedIn(session)) {
          return toolError("Not signed in to YouTube. Call the sign_in tool first.", "NOT_SIGNED_IN");
        }
        return callback(...args);
      }) as never);
  },
});

registerChannelOverviewTool(analyticsServer, analyticsService);
registerVideoAnalyticsTool(analyticsServer, analyticsService, videoService);
registerDailyPerformanceTool(analyticsServer, analyticsService);
registerImpressionsAndCtrTool(analyticsServer, reachService);
registerListVideosTool(analyticsServer, videoService, async () => (await channel.get()).uploadsPlaylistId);
registerTopVideosTool(analyticsServer, analyticsService, videoService, reachService);
registerTrafficSourcesTool(analyticsServer, analyticsService);
registerAudienceBreakdownTool(analyticsServer, analyticsService);
registerRevenueAnalyticsTool(analyticsServer, analyticsService);
registerComparePeriodsTool(analyticsServer, analyticsService);
registerCustomReportTool(analyticsServer, analyticsService);
registerAudienceRetentionTool(analyticsServer, analyticsService, videoService);
registerCompareVideoLaunchesTool(analyticsServer, analyticsService, videoService);

console.error(
  `[youtube-analytics-mcp] Started. ${
    !credentialsConfigured() ? "Google credentials not configured." : isSignedIn(session) ? "Signed in." : "Not signed in yet: use the sign_in tool."
  }`,
);

const transport = new StdioServerTransport();
await server.connect(transport);
