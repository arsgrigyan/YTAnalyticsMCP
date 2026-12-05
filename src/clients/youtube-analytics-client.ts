import type { OAuth2Client } from "google-auth-library";
import type { youtubeAnalytics_v2 } from "googleapis";
// Single API module, not the googleapis root (see youtube-data-client.ts).
import { youtubeAnalytics } from "googleapis/build/src/apis/youtubeAnalytics/index.js";

export function createYoutubeAnalyticsClient(auth: OAuth2Client): youtubeAnalytics_v2.Youtubeanalytics {
  return youtubeAnalytics({ version: "v2", auth });
}
