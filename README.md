# Anonymous Q&A Message Page

A zero-dependency Node.js (18+) anonymous message page that relays visitor Q&A messages to a Discord channel through a hardened server-side webhook proxy — plus a Vercel-compatible serverless handler (`api/send.js`).

## 1. Run locally

Requirements: **Node.js 18+** (no `npm install` needed; zero external dependencies).

```bash
node server.js
```

Or:

```bash
npm start
```

The server binds to `http://127.0.0.1:3000` by default (override with `HOST` and `PORT` environment variables). It runs cleanly even before you configure a Discord webhook — `GET /api/health` returns `{ "ok": true, "webhookConfigured": false }` and `POST /api/send` returns `503` until `DISCORD_WEBHOOK_URL` is set.

Run the test suite with:

```bash
npm test
```

## 2. Create a Discord webhook & add it to `.env`

1. In Discord, open **Server Settings → Integrations → Webhooks → New Webhook**.
2. Choose the channel where anonymous messages should arrive and copy the webhook URL.
3. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
   *(On Windows PowerShell: `Copy-Item .env.example .env`)*
4. Paste your URL into `.env`:
   ```env
   DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/<numeric-id>/<token>
   ```
5. Restart `node server.js`. The startup log will print `Discord webhook: configured` (without ever printing the URL).

> **Important security warning:**
> - **Never commit `.env`** to Git (it is already listed in `.gitignore`).
> - **Never paste your Discord webhook URL into `public/` client-side JavaScript or HTML.** Anyone could extract it and spam or delete your webhook. Always keep it server-side in `DISCORD_WEBHOOK_URL`.

Allowed webhook hosts are strictly: `discord.com`, `discordapp.com`, `canary.discord.com`, and `ptb.discord.com` over HTTPS only.

## 3. Customize `public/config.js` labels

Edit `public/config.js` to customize the displayed text (for example the pill label, wordmark, subtitle, modal headings, or prompt ideas) without touching backend code or exposing any secrets.

## 4. Deploy (`api/send.js`)

This project includes a Vercel-compatible serverless function at `api/send.js` that handles `POST /api/send` using the same shared `lib/webhook.js` validation and relay logic:

1. Deploy the repository to Vercel (or any Node 18+ host supporting `api/send.js` serverless handlers and serving `public/` statically).
2. Add `DISCORD_WEBHOOK_URL` as a **secret environment variable** in your hosting dashboard (never in client code).
3. On Vercel, `api/send.js` serves `POST /api/send`. Note that:
   - `GET /api/health` is served automatically by `server.js` when self-hosting. If deploying on Vercel and you want `/api/health` too, you can optionally add a small `api/health.js` calling `isWebhookConfigured()` from `../lib/webhook`.
   - In-memory rate limiting in `api/send.js` is best-effort per warm serverless instance (for strict global rate limits behind heavy traffic, add an edge/platform rate-limit rule at your host).
   - For self-hosting on a VPS or container, run `node server.js` behind HTTPS (e.g., Caddy or Nginx).

## 5. Built-in privacy & security protections

- **No metadata collection or leakage:** Only the visitor's intentionally submitted `message` text and an ISO timestamp are sent to Discord. IP addresses, `User-Agent`, `Referer`, cookies, geolocation, headers, and fingerprints are never collected, logged, persisted, or forwarded.
- **Strict SSRF protection:** `lib/webhook.js` allows only `https:` URLs targeting `discord.com`, `discordapp.com`, `canary.discord.com`, or `ptb.discord.com` with path `/api/webhooks/<digits>/<token>`, no credentials/query/fragment/custom port, and `redirect: 'error'` on outbound fetches.
- **Mention safety:** Outbound Discord payloads always include `allowed_mentions: { parse: [] }` so messages cannot trigger `@everyone`, `@here`, role, or user pings.
- **Secret redaction:** Webhook URLs and raw upstream error bodies are never returned to clients or logged on error.
- **Request limits & rate limiting:** Enforces `application/json`, 16 KB max body size (`413`), 1–1000 character non-whitespace messages (`400`), and an in-memory sliding-window rate limit of 5 requests / 60s per socket address (`429`). Socket addresses are HMAC-hashed with a random per-process key so raw IPs are not stored even in memory.
- **HTTP & static hardening:** `server.js` sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, and a strict `Content-Security-Policy` (no inline scripts or styles). Static file serving resolves and verifies containment inside `public/` (including `realpath` checks and dotfile/null-byte/traversal blocking).
- **Zero dependencies:** Uses only Node 18+ built-in modules (`http`, `fs`, `path`, `crypto`, `fetch`, `node:test`).
