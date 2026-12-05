import type { youtube_v3 } from "googleapis";

export interface Channel {
  id: string;
  title: string;
  uploadsPlaylistId: string;
}

export class ChannelService {
  constructor(private readonly youtube: youtube_v3.Youtube) {}

  async getAuthenticatedChannel(): Promise<Channel> {
    const res = await this.youtube.channels.list({
      mine: true,
      part: ["snippet", "contentDetails"],
    });

    const item = res.data.items?.[0];
    const uploadsPlaylistId = item?.contentDetails?.relatedPlaylists?.uploads;

    if (!item?.id || !item.snippet?.title || !uploadsPlaylistId) {
      throw new Error("Could not resolve the authenticated channel.");
    }

    return {
      id: item.id,
      title: item.snippet.title,
      uploadsPlaylistId,
    };
  }
}
