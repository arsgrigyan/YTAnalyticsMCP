// Reach sync and upload listing against fake Google clients: no network.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, test } from "node:test";
import type { OAuth2Client } from "google-auth-library";
import type { youtube_v3, youtubereporting_v1 } from "googleapis";
import { loadReachCache, saveReachCache } from "../../src/cache/reach-cache.js";
import { ReachService, toIsoDate } from "../../src/services/reach-service.js";
import { VideoService } from "../../src/services/video-service.js";

process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), "yt-analytics-test-"));
beforeEach(() => fs.rmSync(path.join(process.env.HOME!, ".youtube-analytics-mcp"), { recursive: true, force: true }));

const csv = (date: string, video: string, impressions: number, ctr: number) =>
  `date,video_id,video_thumbnail_impressions,video_thumbnail_impressions_ctr\n${date},${video},${impressions},${ctr}\n`;

/** A fake Reporting API with one job whose reports come back two per page. */
function fakeReporting(jobId: string, reports: Array<{ id: string; createTime: string }>) {
  const listCalls: Array<Record<string, unknown>> = [];
  const client = {
    jobs: {
      list: async () => ({ data: { jobs: [{ id: jobId, reportTypeId: "channel_reach_basic_a1" }] } }),
      create: async () => {
        throw new Error("should reuse the existing job");
      },
      reports: {
        list: async (params: { pageToken?: string; createdAfter?: string }) => {
          listCalls.push(params);
          const after = reports.filter((r) => !params.createdAfter || r.createTime > params.createdAfter);
          const start = Number(params.pageToken ?? 0);
          const page = after.slice(start, start + 2);
          return {
            data: {
              reports: page.map((r) => ({ ...r, downloadUrl: `https://youtubereporting.googleapis.com/v1/media/${r.id}` })),
              nextPageToken: start + 2 < after.length ? String(start + 2) : undefined,
            },
          };
        },
      },
    },
  };
  return { client: client as unknown as youtubereporting_v1.Youtubereporting, listCalls };
}

const auth = { getAccessToken: async () => ({ token: "t" }) } as unknown as OAuth2Client;

function stubFetch(bodies: Record<string, string>) {
  globalThis.fetch = (async (url: string) => {
    const id = String(url).split("/").pop()!;
    if (!(id in bodies)) return new Response("boom", { status: 500, statusText: "Server Error" });
    return new Response(bodies[id], { status: 200 });
  }) as typeof fetch;
}

test("reach sync reads every page, oldest report first, so newer data wins", async () => {
  const { client } = fakeReporting("job1", [
    { id: "r3", createTime: "2026-11-03T00:00:00Z" },
    { id: "r1", createTime: "2026-11-01T00:00:00Z" },
    { id: "r2", createTime: "2026-11-02T00:00:00Z" },
  ]);
  stubFetch({
    r1: csv("2026-10-31", "v1", 100, 0.05),
    r2: csv("2026-11-01", "v1", 50, 0.1),
    r3: csv("2026-10-31", "v1", 120, 0.06), // a correction for an earlier day
  });
  const service = new ReachService(client, auth, async () => "UC_A");
  const status = await service.sync();
  assert.equal(status.reportsIngestedThisSync, 3);
  const cache = loadReachCache();
  assert.equal(cache.channelId, "UC_A");
  assert.equal(cache.lastSyncTime, "2026-11-03T00:00:00Z");
  assert.equal(cache.byDate["2026-10-31"]!.v1!.impressions, 120);
});

test("reach data from another channel is discarded, not mixed in", async () => {
  saveReachCache({
    channelId: "UC_OLD",
    jobId: "old-job",
    lastSyncTime: "2026-11-30T00:00:00Z",
    byDate: { "2026-11-01": { oldvideo: { impressions: 999, ctr: 0.5 } } },
  });
  const { client, listCalls } = fakeReporting("new-job", [{ id: "n1", createTime: "2026-11-01T00:00:00Z" }]);
  stubFetch({ n1: csv("2026-11-01", "v9", 10, 0.1) });
  const service = new ReachService(client, auth, async () => "UC_NEW");
  await service.sync();
  assert.equal(listCalls[0]!.jobId, "new-job");
  assert.equal(listCalls[0]!.createdAfter, undefined);
  const reach = service.getChannelReach({ startDate: "2026-11-01", endDate: "2026-11-01" });
  assert.equal(reach.impressions, 10);
});

test("a failed download (e.g. rate limiting) keeps what was ingested, reports what is pending, and resumes next time", async () => {
  const { client, listCalls } = fakeReporting("job1", [
    { id: "ok", createTime: "2026-11-01T00:00:00Z" },
    { id: "bad", createTime: "2026-11-02T00:00:00Z" },
  ]);
  stubFetch({ ok: csv("2026-10-31", "v1", 100, 0.05) });
  const service = new ReachService(client, auth, async () => "UC_A");
  const partial = await service.sync();
  assert.equal(partial.reportsIngestedThisSync, 1);
  assert.equal(partial.reportsPending, 1);
  assert.match(partial.downloadError ?? "", /Failed to download/);
  assert.equal(loadReachCache().lastSyncTime, "2026-11-01T00:00:00Z");
  assert.equal(loadReachCache().byDate["2026-10-31"]!.v1!.impressions, 100);

  stubFetch({ bad: csv("2026-11-01", "v1", 7, 0.1) });
  assert.equal((await service.sync()).reportsPending, 0);
  assert.equal(listCalls.at(-1)!.createdAfter, "2026-11-01T00:00:00Z");
  assert.equal(loadReachCache().byDate["2026-11-01"]!.v1!.impressions, 7);
});

/** A fake Data API channel with `count` uploads, one a day going back from 2026-12-01, newest first. */
function fakeYoutube(count: number) {
  const ids = Array.from({ length: count }, (_, i) => `vid${String(i).padStart(8, "0")}`);
  const publishedAt = (i: number) => new Date(Date.UTC(2026, 11, 1 - i, 15)).toISOString();
  let playlistCalls = 0;
  const client = {
    playlistItems: {
      list: async ({ maxResults, pageToken }: { maxResults: number; pageToken?: string }) => {
        playlistCalls++;
        const start = Number(pageToken ?? 0);
        const page = ids.slice(start, start + maxResults);
        return {
          data: {
            items: page.map((videoId) => ({ contentDetails: { videoId } })),
            nextPageToken: start + maxResults < ids.length ? String(start + maxResults) : undefined,
          },
        };
      },
    },
    videos: {
      list: async ({ id }: { id: string[] }) => ({
        data: {
          items: id.map((videoId) => {
            const i = ids.indexOf(videoId);
            return { id: videoId, snippet: { title: videoId, publishedAt: publishedAt(i) }, contentDetails: { duration: i % 2 ? "PT10M" : "PT30S" } };
          }),
        },
      }),
    },
  };
  return { service: new VideoService(client as unknown as youtube_v3.Youtube), calls: () => playlistCalls };
}

test("list_videos finds matches older than the 200 most recent uploads", async () => {
  const { service } = fakeYoutube(800); // January 2025 is ~670 uploads back
  const result = await service.listVideos("UU", { publishedAfter: "2025-01-01", publishedBefore: "2025-01-31" });
  assert.equal(result.complete, true);
  assert.equal(result.videos.length, 20);
  assert.ok(result.videos.every((v) => v.publishedAt.startsWith("2025-01")));
});

test("list_videos stops paging once uploads are older than published_after", async () => {
  const { service, calls } = fakeYoutube(1000);
  const result = await service.listVideos("UU", { publishedAfter: "2026-11-01", limit: 200 });
  assert.equal(result.videos.length, 31);
  assert.equal(result.complete, true);
  assert.equal(calls(), 2);
});

test("list_videos reports when it stopped before searching everything", async () => {
  const { service } = fakeYoutube(3000);
  const result = await service.listVideos("UU", { publishedBefore: "2010-01-01" });
  assert.equal(result.videos.length, 0);
  assert.equal(result.complete, false);
  assert.equal(result.scanned, 2000);
});

test("list_videos without filters fetches just enough", async () => {
  const { service, calls } = fakeYoutube(600);
  const result = await service.listVideos("UU", { limit: 20, type: "all" });
  assert.equal(result.videos.length, 20);
  assert.equal(calls(), 1);
});

test("reach report dates (YYYYMMDD) are stored as YYYY-MM-DD so date ranges match them", async () => {
  assert.equal(toIsoDate("20261101"), "2026-11-01");
  assert.equal(toIsoDate("2026-11-01"), "2026-11-01");
  const { client } = fakeReporting("job1", [{ id: "c1", createTime: "2026-11-02T00:00:00Z" }]);
  stubFetch({ c1: csv("20261101", "v1", 40, 0.05) });
  const service = new ReachService(client, auth, async () => "UC_A");
  const status = await service.sync();
  assert.equal(status.earliestDate, "2026-11-01");
  assert.deepEqual(service.getChannelReach({ startDate: "2026-11-01", endDate: "2026-11-30" }), { impressions: 40, ctr: 0.05 });
});
