import type { youtube_v3 } from "googleapis";
import { parseIso8601DurationToSeconds } from "../utils/duration.js";

export interface VideoMetadata {
  id: string;
  title: string;
  publishedAt: string;
  durationSeconds: number;
  thumbnailUrl?: string;
  tags?: string[];
}

export type VideoType = "all" | "long_form" | "short";

// YouTube expanded the Shorts duration limit to 3 minutes in 2024.
const SHORT_MAX_DURATION_SECONDS = 180;

export interface ListVideosOptions {
  limit?: number;
  publishedAfter?: string;
  publishedBefore?: string;
  type?: VideoType;
}

export interface VideoListResult {
  videos: VideoMetadata[];
  /** How many uploads were checked. */
  scanned: number;
  /** False if the search stopped at MAX_SCANNED before finding `limit` matches. */
  complete: boolean;
}

/** Upper bound on uploads checked per filtered search (each 50 costs two quota units). */
const MAX_SCANNED = 2000;

function matchesFilters(video: VideoMetadata, options: ListVideosOptions): boolean {
  if (options.publishedAfter && video.publishedAt < options.publishedAfter) return false;
  if (options.publishedBefore && video.publishedAt > `${options.publishedBefore}T23:59:59Z`) return false;
  if (options.type === "short") return video.durationSeconds <= SHORT_MAX_DURATION_SECONDS;
  if (options.type === "long_form") return video.durationSeconds > SHORT_MAX_DURATION_SECONDS;
  return true;
}

export class VideoService {
  constructor(private readonly youtube: youtube_v3.Youtube) {}

  /**
   * The channel's uploads, newest first, filtered by publish date and type.
   * With a filter it keeps paging back through the uploads playlist until it
   * has `limit` matches, reaches videos older than `publishedAfter`, or has
   * checked MAX_SCANNED uploads; `complete` is false only in that last case.
   */
  async listVideos(uploadsPlaylistId: string, options: ListVideosOptions = {}): Promise<VideoListResult> {
    const limit = options.limit ?? 20;
    const needsFilter = Boolean(options.publishedAfter || options.publishedBefore || (options.type && options.type !== "all"));
    const matches: VideoMetadata[] = [];
    let scanned = 0;
    let pageToken: string | undefined;

    do {
      const res = await this.youtube.playlistItems.list({
        part: ["contentDetails"],
        playlistId: uploadsPlaylistId,
        maxResults: needsFilter ? 50 : Math.min(50, limit - matches.length),
        pageToken,
      });
      pageToken = res.data.nextPageToken ?? undefined;
      const ids = (res.data.items ?? []).flatMap((item) => (item.contentDetails?.videoId ? [item.contentDetails.videoId] : []));
      scanned += ids.length;

      const page = await this.fetchVideoMetadata(ids);
      matches.push(...page.filter((video) => matchesFilters(video, options)));

      // Uploads are listed newest first: once a whole page predates
      // publishedAfter, nothing further back can match.
      if (options.publishedAfter && page.length > 0 && page.every((v) => v.publishedAt < options.publishedAfter!)) {
        pageToken = undefined;
      }
    } while (pageToken && matches.length < limit && scanned < MAX_SCANNED);

    return { videos: matches.slice(0, limit), scanned, complete: !pageToken || matches.length >= limit };
  }

  async getVideoById(id: string): Promise<VideoMetadata | null> {
    const [video] = await this.fetchVideoMetadata([id]);
    return video ?? null;
  }

  async getVideosByIds(ids: string[]): Promise<VideoMetadata[]> {
    return this.fetchVideoMetadata(ids);
  }

  private async fetchVideoMetadata(ids: string[]): Promise<VideoMetadata[]> {
    const byId = new Map<string, VideoMetadata>();

    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50);
      const res = await this.youtube.videos.list({
        part: ["snippet", "contentDetails"],
        id: batch,
      });

      for (const item of res.data.items ?? []) {
        if (!item.id || !item.snippet?.title || !item.snippet.publishedAt || !item.contentDetails?.duration) {
          continue;
        }

        byId.set(item.id, {
          id: item.id,
          title: item.snippet.title,
          publishedAt: item.snippet.publishedAt,
          durationSeconds: parseIso8601DurationToSeconds(item.contentDetails.duration),
          thumbnailUrl: item.snippet.thumbnails?.high?.url ?? item.snippet.thumbnails?.default?.url ?? undefined,
          tags: item.snippet.tags ?? undefined,
        });
      }
    }

    return ids.map((id) => byId.get(id)).filter((video): video is VideoMetadata => video !== undefined);
  }
}
