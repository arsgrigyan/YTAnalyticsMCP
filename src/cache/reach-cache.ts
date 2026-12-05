import { readJsonFile, storePath, writePrivateJson } from "../utils/private-store.js";

const cacheFile = () => storePath("reach-cache.json");

export interface ReachMetrics {
  impressions: number;
  ctr: number;
}

export interface ReachCacheFile {
  /** The channel this data belongs to; the cache is discarded when the signed-in channel changes. */
  channelId: string | null;
  jobId: string | null;
  lastSyncTime: string | null;
  byDate: Record<string, Record<string, ReachMetrics>>;
}

export function emptyReachCache(channelId: string | null = null): ReachCacheFile {
  return { channelId, jobId: null, lastSyncTime: null, byDate: {} };
}

export function loadReachCache(): ReachCacheFile {
  const data = readJsonFile(cacheFile()) as Partial<ReachCacheFile> | null;
  if (!data || typeof data !== "object" || typeof data.byDate !== "object" || data.byDate === null) {
    return emptyReachCache();
  }
  return {
    channelId: data.channelId ?? null,
    jobId: data.jobId ?? null,
    lastSyncTime: data.lastSyncTime ?? null,
    byDate: data.byDate,
  };
}

export function saveReachCache(cache: ReachCacheFile): void {
  writePrivateJson(cacheFile(), cache);
}
