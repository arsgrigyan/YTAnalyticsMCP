# Security

This is a local, single-user, read-only MCP server. It runs on your machine, talks to Claude over stdin/stdout and only to Google's APIs over the network. Its only network listener is a short-lived, loopback-only OAuth callback while you sign in. This document describes the threat model and how the code maps to the [OWASP Top 10](https://owasp.org/www-project-top-ten/).

## What this server can and cannot do

- **Cannot** edit, upload, publish, delete or change anything on your channel. It requests only read-only scopes: `youtube.readonly`, `yt-analytics.readonly` and `yt-analytics-monetary.readonly`.
- **Can** read your own channel's Analytics, video metadata and, through a bulk-report job, thumbnail impressions/CTR. Every Analytics query is hardcoded to `channel==MINE`.

## Secrets and where they live

| Secret | Location | Protection |
|---|---|---|
| OAuth client ID and secret | Installed plugin: the plugin's options in Claude. The secret is marked sensitive, so Claude keeps it in the system's secure credential store; the client ID goes in Claude's user settings. Running from source: `.env` in the project folder. | `.env` is gitignored; keep it readable only by you (`chmod 600 .env`). |
| OAuth refresh token | `~/.youtube-analytics-mcp/token.json` | File mode `600` and directory `700`, enforced on every write; written atomically; outside the project. Tied to the OAuth client that issued it. |
| Reach-report cache | `~/.youtube-analytics-mcp/reach-cache.json` | Same as above. It holds only aggregated impression/CTR numbers, no credentials. |

No secret is logged. Logs go to stderr only (stdout carries the MCP protocol) and contain only the channel title and generic status or error messages. The installed plugin never reads a `.env` file.

**If you think your client secret or refresh token has leaked:**
1. Revoke access at [myaccount.google.com/permissions](https://myaccount.google.com/permissions) and delete `~/.youtube-analytics-mcp/token.json`.
2. Open your client at [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients), click **Add secret**, and put the new secret in the plugin options (or `.env`).
3. On the same page, **Disable** the old secret, then delete it. A client can hold at most two secrets.
4. Ask Claude to sign in again.

## OWASP Top 10 (2021): how each applies

**A01 Broken Access Control.** The OAuth callback server binds to `127.0.0.1` only and closes after the first genuine callback, or after 5 minutes. Every callback must carry the random `state` value of this sign-in; anything else (another local process, a web page probing ports) is refused and ignored, so it can neither complete nor cancel the real sign-in.

**A02 Cryptographic Failures.** All Google API traffic uses HTTPS through Google's own client libraries; nothing bypasses TLS. The refresh token at rest is protected by file permissions rather than encryption; see Trade-offs.

**A03 Injection.** `video_id` is checked against YouTube's exact ID format (`/^[A-Za-z0-9_-]{11}$/`) before it goes into an Analytics filter string. `run_custom_report` accepts only metrics and dimensions from an allowlist. The browser for sign-in is opened with `execFile` (no shell) and only with the Google sign-in URL the server built.

**A04 Insecure Design.** Sign-in uses PKCE (`S256`), as recommended for desktop apps, which protects against authorization-code interception.

**A05 Security Misconfiguration.** `.env`, tokens and the cache are gitignored or outside the project and permission-restricted. `.env.example` has placeholders only.

**A06 Vulnerable and Outdated Components.** Dependencies are pinned by `package-lock.json`. Run `npm audit` for the current advisory status. The plugin ships a single bundled file that contains only the packages listed in `plugins/youtube-analytics/server/THIRD_PARTY_LICENSES.md`; development tools and unused parts of the Google client libraries are not included.

**A07 Identification and Authentication Failures.** Token exchange and refresh are handled by Google's `google-auth-library`, not custom code. Sign-in is refused if Google does not return a refresh token.

**A08 Software and Data Integrity Failures.** Dependencies are lockfile-pinned, and no code is evaluated dynamically (`eval` and similar).

**A09 Security Logging and Monitoring Failures.** Mostly out of scope for a single-user local tool; see Trade-offs.

**A10 Server-Side Request Forgery.** The bulk-report downloader sends the OAuth bearer token only to `googleapis.com` or its subdomains, even though the download URL comes from an authenticated Google API response.

## Trade-offs

- **No OS keychain for the refresh token.** A permission-protected file is the same approach `gcloud` and `gh` use. Keychain support would need a native dependency.
- **No audit log.** One user, no remote attack surface beyond the short sign-in window.

## Reporting a problem

If you find a vulnerability, please open an issue on this repository. If it could expose tokens, open an issue asking for a private contact first, without the details.
