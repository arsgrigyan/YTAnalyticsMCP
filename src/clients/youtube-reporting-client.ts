import type { OAuth2Client } from "google-auth-library";
import type { youtubereporting_v1 } from "googleapis";
// Single API module, not the googleapis root (see youtube-data-client.ts).
import { youtubereporting } from "googleapis/build/src/apis/youtubereporting/index.js";

export function createYoutubeReportingClient(auth: OAuth2Client): youtubereporting_v1.Youtubereporting {
  return youtubereporting({ version: "v1", auth });
}
