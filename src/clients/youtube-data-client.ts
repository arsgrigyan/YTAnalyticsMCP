import type { OAuth2Client } from "google-auth-library";
import type { youtube_v3 } from "googleapis";
// Import the single API module, not the googleapis root, so a bundle only
// carries this API instead of every Google API.
import { youtube } from "googleapis/build/src/apis/youtube/index.js";

export function createYoutubeDataClient(auth: OAuth2Client): youtube_v3.Youtube {
  return youtube({ version: "v3", auth });
}
