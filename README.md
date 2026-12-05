# YouTube Analytics for Claude

A local, **read-only** MCP server, packaged as a Claude plugin, that lets Claude read your own YouTube channel's private Analytics: views, watch time, retention curves, subscribers, traffic sources, audience demographics, revenue, and thumbnail impressions/CTR.

Nothing in it can edit, upload, publish or delete anything on your channel:
- **Scopes:** it asks Google only for `youtube.readonly`, `yt-analytics.readonly` and `yt-analytics-monetary.readonly`.
- **Your channel only:** every Analytics query is hardcoded to `channel==MINE`.
- **Local:** it runs on your computer and talks to Claude over stdin/stdout. Your Google credentials and sign-in never leave your machine except to Google.

See [SECURITY.md](SECURITY.md) for the threat model.

## How it works

1. You create your own Google OAuth client (free, about 5 minutes, [step 1](#1-create-a-google-oauth-client)).
2. You install the plugin in Claude and enter the client ID and secret in its options ([step 2](#2-install-the-plugin)).
3. You ask Claude to sign in. It opens Google's sign-in page in your browser, and you approve read-only access ([step 3](#3-sign-in)).

Each person uses their own Google client and signs in with their own account, so nobody shares credentials.

## Requirements

- **Claude Code**, or the **Code** tab of the Claude desktop app. The server runs on your computer, so it doesn't work in Claude on the web.
- **Node.js 22 or newer** on your `PATH` (check with `node -v`). On macOS: `brew install node`.
- **A Google account that owns or manages the YouTube channel.** Do every Google step below while signed in with it.

## 1. Create a Google OAuth client

Google renames console menus often, so these steps use direct links where possible.

**Use Google's Personal mode.** It's meant for an app only you use. In Personal mode:
- The sign-in **doesn't expire after 7 days**.
- There's **no "unverified app" warning** and **no app verification**.
- You **don't need a homepage or privacy policy**.

The trade-off: only the Google account that creates the client can sign in with it, which is what a personal analytics tool needs.

**1a. Create the client on the Personal mode page**

> Don't create a project first and then try to switch it to Personal. The normal **Google Auth Platform → Get started** wizard offers only *Internal* and *External*, and an existing app can't be switched to Personal. The page below creates its own project.

1. Open **https://console.cloud.google.com/auth/overview/personal**
2. **Select Project:** leave it on **Create a new project**. Google creates a project called `personal-mode-app`. If the dropdown shows nothing else, that's normal: it lists only projects eligible for Personal mode.
3. **Application type:** choose **Desktop app**. Give it any name, and leave "Use this client for an AI-powered agent" unticked.
4. Tick the Terms of Service box and click **Continue**.
5. In the **"OAuth client created"** dialog, **copy the Client ID and Client secret right away.** Google shows the secret in full only once. If you lose it, open the client at [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients) and click **Add secret** to get a new one. If you use **Download JSON**, delete that file once you've saved the values in the plugin options.

**1b. Enable the three APIs in that project**

1. In the top-bar project picker, select **`personal-mode-app`**.
2. Open each of these and click **Enable**:
   - [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com)
   - [YouTube Analytics API](https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com)
   - [YouTube Reporting API](https://console.cloud.google.com/apis/library/youtubereporting.googleapis.com) (for thumbnail impressions/CTR, see [below](#impressions-and-ctr))
3. Check that all three are listed at **https://console.cloud.google.com/apis/dashboard**. New projects come with other Google APIs enabled by default; leave those alone.

**1c. Optional: rename the project.** ☰ → **IAM & Admin → Settings**, change **Project name**, **Save**. The name is only a label on Google's side.

<details>
<summary><b>Fallback if Personal mode isn't available to your account: External + Testing</b></summary>

1. Create a project, open https://console.cloud.google.com/auth/overview, click **Get started**, and choose **External**.
2. Under **Audience → Test users**, add your own account.
3. Under **Clients → Create client**, choose **Desktop app**.
4. Enable the three APIs as in 1b.
5. Leave the app in **Testing**. (**Publish app** stays greyed out until the app has a homepage and privacy policy on a verified domain.)

Everything works, but Google expires the sign-in every 7 days, so you'll need to sign in again weekly.
</details>

## 2. Install the plugin

This repository is a Claude plugin marketplace with one plugin, `youtube-analytics`.

**2a. Install.** In Claude Code, run these two commands, and pick an install scope when asked (**user** makes it available in every project):

```
/plugin marketplace add arsgrigyan/YTAnalyticsMCP
/plugin install youtube-analytics@youtube-analytics
```

In the Claude desktop app's **Code** tab, click **+** next to the prompt box → **Plugins** (or **Add plugins**), add the marketplace `arsgrigyan/YTAnalyticsMCP`, and install **YouTube Analytics**.

**2b. Set the options.** Open `/plugin` → **Installed** → **youtube-analytics** → **Configure options**, and fill in:

| Option | Value |
|---|---|
| **Google OAuth client ID** | The Client ID from step 1, ending in `.apps.googleusercontent.com`. |
| **Google OAuth client secret** | The Client secret from step 1. Claude keeps it in your system's secure credential store. |
| **Show revenue in** | Optional 3-letter code of the currency to show revenue in, e.g. `EUR`. Default `USD`. YouTube converts the figures at its own exchange rates, so this doesn't need to match the currency you're paid in, and totals can differ slightly from your AdSense payout. |

Then run `/reload-plugins`, or restart Claude, so the server starts with the new options. Use the same menu to change them later. Switching to a different OAuth client signs you out, so sign in again afterwards.

**Updating:** plugins from third-party marketplaces don't update automatically. Open `/plugin` → **Installed** → **youtube-analytics** → **Update now**, or turn on auto-update for the marketplace under `/plugin` → **Marketplaces**.

## 3. Sign in

Ask Claude: *"Sign in to YouTube Analytics."* Claude calls the `sign_in` tool, which opens Google's sign-in page in your browser. If the browser doesn't open, Claude shows you the link.

1. **Choose the account that created the OAuth client.** In Personal mode no other account can sign in.
2. If you're asked to pick a **channel or Brand Account**, pick the channel you want analytics for.
3. If the three read-only permissions appear as **checkboxes, tick all three**. Some tools fail if one is left out.
4. When the page says you're done, close the tab and tell Claude. It calls `sign_in` again and confirms with your channel's name.

The sign-in link expires after 5 minutes. The refresh token is saved at `~/.youtube-analytics-mcp/token.json`, readable only by your user, and access tokens are refreshed automatically from then on. Signing in, out or switching channel in one Claude window applies to all your open windows.

To switch channels, ask Claude to *"switch my YouTube Analytics channel"*. It deletes the saved sign-in on this computer and opens Google's page, where you pick the other channel. (Claude does this by calling `sign_in` with `force: true`.) In Personal mode you can switch only between channels of the same Google account, because no other account can sign in.

Then try: *"How did my channel do in the last 28 days?"*

## Tools

| Tool | What it does |
|---|---|
| `health_check` | Server status: version, whether credentials are configured, whether you're signed in. |
| `sign_in` | Signs in through your browser, or confirms which channel you're signed in to. `force: true` signs out locally first. |
| `get_channel_overview` | Views, watch time, retention, subscribers and revenue for a date range or preset (`last_7_days`/`last_28_days`/`last_90_days`/`last_365_days`). |
| `list_videos` | Your uploads with metadata, newest first, filterable by publish date and long-form vs Shorts (3 minutes or less counts as a Short). |
| `get_video_analytics` | Detailed analytics for one video. |
| `get_top_videos` | Ranks videos by a metric (views, watch time, retention, subscribers, revenue, impressions, CTR). |
| `get_daily_performance` | Day-by-day time series. |
| `get_traffic_sources` | Views and watch time by traffic source (search, suggested, Shorts feed, external…), channel-wide or per video. |
| `get_audience_breakdown` | Audience by country, age group or gender. |
| `get_revenue_analytics` | Revenue totals, or broken down by video or day. Returns `available: false` instead of made-up numbers if revenue data isn't accessible. |
| `compare_periods` | A period against an earlier baseline (e.g. this month vs. last month), with absolute and percentage change. |
| `get_impressions_and_ctr` | Thumbnail impressions and click-through rate. **Async**, see below. |
| `run_custom_report` | Ad-hoc Analytics queries, limited to an allowlist of metrics and dimensions. |
| `get_audience_retention` | Retention curve for one video: `audienceWatchRatio` (share of viewers still watching; above 1.0 with rewatches) and `relativeRetentionPerformance` (vs YouTube videos of similar length, 0.5 = median) at each ~1% of runtime. `sample_every` defaults to 5 (~20 points); pass 1 for the full curve. Dates default to publish date through yesterday. |
| `compare_video_launches` | Compares 2–10 videos fairly by lining up daily `views` or `estimatedMinutesWatched` by days since each one was published. Returns per-day values, running totals cut off at each video's real age, and a leaderboard at the oldest day all of them have reached. `window_days` is 1–90 (default 28); `as_of_date` defaults to yesterday. |

## About the data

- **Analytics lags 1–3 days; there are no realtime numbers.** YouTube Analytics counts days in Pacific time, so date ranges end yesterday (Pacific time) by default and each video's day 0 is its publish date in Pacific time, and the last day or two can read low until YouTube catches up. When comparing a brand-new video with `compare_video_launches`, pass an `as_of_date` 2–3 days back.
- **Retention needs volume.** YouTube withholds the retention curve for videos below a watch-time threshold; `get_audience_retention` then returns an empty curve with a note, not an error.
- **One video per retention call.** The API accepts a list but silently returns only the first video's curve, so the tool rejects lists.

### Impressions and CTR

YouTube doesn't expose thumbnail impressions or CTR through the interactive Analytics API. They exist only in YouTube's bulk **Reach report**, produced by a separate, asynchronous API:

1. The first call to `get_impressions_and_ctr` registers a reporting job with Google (`jobs.create`; this only asks Google to prepare reports, it changes nothing on your channel).
2. Google takes **24–48 hours** to produce the first report, then roughly one a day.
3. Each call to `get_impressions_and_ctr` (or `get_top_videos` sorted by impressions/CTR) downloads any new reports into `~/.youtube-analytics-mcp/reach-cache.json` and answers from there.

Until the first report arrives these tools return `impressions: 0`, `impressionsCtr: null` and a `note` saying why. That's expected on first use.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| **`MISSING_CREDENTIALS`** | The client ID or secret isn't set. Fill them in under **Configure options** ([step 2b](#2-install-the-plugin)), then run `/reload-plugins`. |
| **`NOT_SIGNED_IN`** | Ask Claude to sign in (the `sign_in` tool). |
| **`client_user_mismatch`, "Access blocked" or "app not available" on Google's page** | Personal mode: you chose a different account than the one that created the client. External/Testing: your account isn't in **Test users**. |
| **`deleted_client`** | Google deletes OAuth clients that go unused for six months, after emailing a warning. Restore it within 30 days from the console's deleted-credentials page, or create a new client and update the options. |
| **"…API has not been used in project … or it is disabled"** | One of the three APIs isn't enabled in the project that owns your OAuth client (step 1b). |
| **`invalid_client` / `redirect_uri_mismatch`** | The client isn't a **Desktop app**, or the ID or secret was pasted with extra characters. |
| **"Google did not return a refresh token"** | Remove the app at https://myaccount.google.com/permissions, then sign in again. |
| **Tools fail after working before** (access revoked or expired) | Ask Claude to sign out of YouTube Analytics and sign in again. |
| **The plugin's server doesn't start** | Check that `node -v` prints 22 or newer. The desktop app may not see a `node` installed only through your shell profile; installing Node with Homebrew or the official installer puts it on the system `PATH`. |
| **Revenue is always `0` or null** | The channel isn't monetized, or the numbers really are zero. `get_revenue_analytics`'s `available` field tells an access failure from real zeros. |
| **Impressions/CTR return nothing** | Check `dataCoverage` in the response. If `earliestDate` is `null`, the first bulk report hasn't arrived yet (up to 48 hours after the first call). |

**Revoking access:** remove the app at https://myaccount.google.com/permissions, delete `~/.youtube-analytics-mcp/`, and uninstall the plugin. You can also delete the OAuth client at [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients) (restorable for 30 days). If a secret may have leaked, see [SECURITY.md](SECURITY.md).

## Development

Run from source with Node 22+:

```bash
npm ci
npm run build
npm test
```

| Command | What it does |
|---|---|
| `npm run build` | Compiles TypeScript to `dist/`. |
| `npm test` | Runs the unit tests with Node's built-in test runner. They cover date math, duration and CSV parsing, report mapping, period comparison, retention sampling, launch-race helpers, settings parsing and the sign-in callback flow (with the token exchange stubbed, no network). |
| `npm run bundle` | Rebuilds the plugin's single-file server `plugins/youtube-analytics/server/index.mjs` with esbuild, and regenerates `THIRD_PARTY_LICENSES.md` next to it. Run it and commit the result after changing code under `src/`, and bump `version` in `plugins/youtube-analytics/.claude-plugin/plugin.json` so installed copies update. |
| `npm run auth` / `npm run auth:status` | Signs in, or shows the sign-in status, from the command line. |
| `npm start` | Starts the server from `dist/`. |

From source, the server reads `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `REVENUE_CURRENCY` from a `.env` file in the project folder: `cp .env.example .env` and fill it in (no quotes, no spaces around `=`). `.env` is gitignored. To point Claude Code at a source build instead of the plugin:

```bash
claude mcp add youtube-analytics -- node /absolute/path/to/this/project/dist/index.js
```

## License

MIT, see [LICENSE](LICENSE). The plugin's bundled server includes third-party packages, whose licenses are reproduced in [THIRD_PARTY_LICENSES.md](plugins/youtube-analytics/server/THIRD_PARTY_LICENSES.md).
