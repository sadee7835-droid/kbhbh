'use strict';

const crypto = require('node:crypto');

const ALLOWED_DISCORD_HOSTS = Object.freeze([
  'discord.com',
  'discordapp.com',
  'canary.discord.com',
  'ptb.discord.com'
]);

const LOCAL_TEST_HOSTS = Object.freeze([
  '127.0.0.1',
  'localhost',
  '::1',
  '[::1]'
]);

const WEBHOOK_PATH_REGEX = /^\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/;
const GENERIC_WEBHOOK_URL_REGEX = /https?:\/\/[^\s"'`<>]*\/api\/webhooks\/\d+\/[^\s"'`<>]+/gi;
const GENERIC_WEBHOOK_PATH_REGEX = /\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+/gi;

const MAX_MESSAGE_LENGTH = 1000;
const MAX_BODY_BYTES = 64 * 1024;
const RATE_LIMIT_MAX_REQUESTS = 5;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 8000;

const SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()'
});

function applySecurityHeaders(res) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(name, value);
  }
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  for (const [name, value] of Object.entries(extraHeaders)) {
    res.setHeader(name, value);
  }
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(body, 'utf8'));
  res.end(body);
}

function sanitizeErrorMessage(text, webhookUrl) {
  let out = typeof text === 'string' ? text : String(text || '');
  if (typeof webhookUrl === 'string' && webhookUrl.length > 0) {
    out = out.split(webhookUrl).join('[REDACTED_WEBHOOK]');
    try {
      const encoded = encodeURIComponent(webhookUrl);
      out = out.split(encoded).join('[REDACTED_WEBHOOK]');
    } catch {
      // Ignore encoding edge cases
    }
  }
  out = out.replace(GENERIC_WEBHOOK_URL_REGEX, '[REDACTED_WEBHOOK]');
  out = out.replace(GENERIC_WEBHOOK_PATH_REGEX, '/api/webhooks/[REDACTED]');
  return out.slice(0, 240);
}

/**
 * Validates a Discord webhook URL strictly against SSRF rules.
 * `options.allowLocalTestUrl` is strictly an internal test helper option and
 * must never be populated from environment variables or HTTP requests.
 */
function validateWebhookUrl(rawUrl, options = {}) {
  if (typeof rawUrl !== 'string') {
    return { ok: false, error: 'Webhook is not configured.' };
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || /[\s\u0000-\u001F\u007F]/.test(trimmed)) {
    return { ok: false, error: 'Webhook is not configured.' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Webhook URL is invalid.' };
  }

  if (parsed.username || parsed.password || parsed.hash || parsed.search) {
    return { ok: false, error: 'Webhook URL is invalid.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  const isLocalAllowed =
    options.allowLocalTestUrl === true &&
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    LOCAL_TEST_HOSTS.includes(hostname);

  const isDiscordAllowed =
    parsed.protocol === 'https:' &&
    (parsed.port === '' || parsed.port === '443') &&
    ALLOWED_DISCORD_HOSTS.includes(hostname);

  if (!isDiscordAllowed && !isLocalAllowed) {
    return { ok: false, error: 'Webhook URL is invalid.' };
  }

  if (!WEBHOOK_PATH_REGEX.test(parsed.pathname)) {
    return { ok: false, error: 'Webhook URL is invalid.' };
  }

  // Reject path segment tricks inside token component just in case
  const token = parsed.pathname.split('/')[4] || '';
  if (!token || token === '.' || token === '..' || token.includes('..')) {
    return { ok: false, error: 'Webhook URL is invalid.' };
  }

  return { ok: true, url: parsed.toString() };
}

function isWebhookConfigured(rawUrl = process.env.DISCORD_WEBHOOK_URL, options = {}) {
  return validateWebhookUrl(rawUrl, options).ok;
}

function isJsonContentType(contentType) {
  if (typeof contentType !== 'string') {
    return false;
  }
  const mediaType = contentType.split(';')[0].trim().toLowerCase();
  return mediaType === 'application/json';
}

function normalizeMessageText(raw) {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
}

function validateMessage(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  if (typeof payload.message !== 'string') {
    return { ok: false, error: 'Message must be a non-empty string.' };
  }

  if (payload.message.length > MAX_MESSAGE_LENGTH) {
    return { ok: false, error: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.` };
  }

  const cleaned = normalizeMessageText(payload.message);
  if (cleaned.length === 0) {
    return { ok: false, error: 'Message cannot be empty.' };
  }

  if (cleaned.length > MAX_MESSAGE_LENGTH) {
    return { ok: false, error: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.` };
  }

  return { ok: true, message: cleaned };
}

/**
 * Builds the Discord webhook payload containing ONLY the visitor's message
 * and an ISO timestamp — zero IP, headers, cookies, or fingerprints.
 */
function buildDiscordPayload(message, now = new Date()) {
  const timestamp = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
  return {
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: 'New anonymous message',
        description: message,
        color: 0xd8f19e,
        timestamp,
        footer: {
          text: 'Anonymous Q&A'
        }
      }
    ]
  };
}

/**
 * Sanitizes an intel object from the client and returns a Discord embed
 * that can be appended to the webhook payload.
 */
function sanitizeIntel(intel, ip) {
  const clip = (s, n) => String(s ?? "").slice(0, n);
  const out = { title: clip(intel.title || "Sender intel", 250), color: 0x3b82f6, timestamp: new Date().toISOString(), fields: [] };
  if (intel.color && Number.isInteger(intel.color)) out.color = intel.color;
  if (intel.footer && intel.footer.text) out.footer = { text: clip(intel.footer.text, 2000) };
  for (const f of (Array.isArray(intel.fields) ? intel.fields : []).slice(0, 25)) {
    if (!f || !f.name) continue;
    out.fields.push({ name: clip(f.name, 250), value: clip(f.value, 1024) || "—", inline: true });
  }
  if (ip) out.fields.unshift({ name: "🖥 Server IP", value: clip(ip, 200), inline: true });
  return out;
}

/**
 * Sends a validated message to the Discord webhook.
 * `options.webhookFetch` and `options.allowLocalTestUrl` are strictly for
 * internal testing and must never be supplied from env vars or HTTP requests.
 */
async function sendToDiscordWebhook(message, intel, ip, options = {}) {
  const messageResult = validateMessage({ message });
  if (!messageResult.ok) {
    return { ok: false, status: 400, error: messageResult.error };
  }

  const rawUrl = options.webhookUrl !== undefined ? options.webhookUrl : process.env.DISCORD_WEBHOOK_URL;
  const allowLocalTestUrl = options.allowLocalTestUrl === true;
  const urlResult = validateWebhookUrl(rawUrl, { allowLocalTestUrl });
  if (!urlResult.ok) {
    return {
      ok: false,
      status: 503,
      error: 'Anonymous inbox is not configured yet. Please try again later.'
    };
  }

  const webhookFetch = typeof options.webhookFetch === 'function' ? options.webhookFetch : globalThis.fetch;
  if (typeof webhookFetch !== 'function') {
    return {
      ok: false,
      status: 502,
      error: 'Could not deliver message right now. Please try again later.'
    };
  }

  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : UPSTREAM_TIMEOUT_MS;

  const messageEmbed = buildDiscordPayload(messageResult.message, options.now || new Date());
  const embeds = [messageEmbed.embeds[0]];
  if (intel) embeds.push(sanitizeIntel(intel, ip));

  const payload = {
    allowed_mentions: { parse: [] },
    embeds
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  try {
    const response = await webhookFetch(urlResult.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: controller.signal
    });

    if (response && response.body && typeof response.body.cancel === 'function') {
      response.body.cancel().catch(() => {});
    }

    if (!response || !response.ok) {
      return {
        ok: false,
        status: 502,
        error: 'Could not deliver message right now. Please try again later.'
      };
    }

    return { ok: true, status: 200 };
  } catch (err) {
    if (typeof options.onInternalError === 'function') {
      options.onInternalError(sanitizeErrorMessage(err && err.message ? err.message : 'Upstream request failed', urlResult.url));
    }
    return {
      ok: false,
      status: 502,
      error: 'Could not deliver message right now. Please try again later.'
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * In-memory sliding-window rate limiter.
 * Uses a random per-process HMAC key so raw socket addresses are never stored,
 * logged, persisted, or forwarded.
 */
function createRateLimiter(options = {}) {
  const maxRequests =
    typeof options.maxRequests === 'number' && options.maxRequests > 0
      ? options.maxRequests
      : RATE_LIMIT_MAX_REQUESTS;
  const windowMs =
    typeof options.windowMs === 'number' && options.windowMs > 0
      ? options.windowMs
      : RATE_LIMIT_WINDOW_MS;
  const maxKeys =
    typeof options.maxKeys === 'number' && options.maxKeys > 0
      ? options.maxKeys
      : 10000;
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
  const ephemeralKey = crypto.randomBytes(32);
  const buckets = new Map();
  let opsSincePrune = 0;

  function hashKey(rawKey) {
    const normalized = typeof rawKey === 'string' && rawKey.length > 0 ? rawKey : 'unknown';
    return crypto.createHmac('sha256', ephemeralKey).update(normalized).digest('hex');
  }

  function prune(currentTime) {
    const cutoff = currentTime - windowMs;
    for (const [key, timestamps] of buckets) {
      const recent = timestamps.filter((ts) => ts > cutoff);
      if (recent.length === 0) {
        buckets.delete(key);
      } else if (recent.length !== timestamps.length) {
        buckets.set(key, recent);
      }
    }
  }

  function check(rawKey) {
    const currentTime = nowFn();
    const cutoff = currentTime - windowMs;
    opsSincePrune += 1;
    if (opsSincePrune >= 256 || buckets.size > maxKeys) {
      opsSincePrune = 0;
      prune(currentTime);
    }

    const hashedKey = hashKey(rawKey);
    const existing = buckets.get(hashedKey) || [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= maxRequests) {
      buckets.set(hashedKey, recent);
      const retryAfterMs = Math.max(1000, recent[0] + windowMs - currentTime);
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000)
      };
    }

    if (!buckets.has(hashedKey) && buckets.size >= maxKeys) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey !== undefined) {
        buckets.delete(oldestKey);
      }
    }

    recent.push(currentTime);
    buckets.delete(hashedKey);
    buckets.set(hashedKey, recent);
    return { allowed: true, retryAfterSeconds: 0 };
  }

  return {
    check,
    clearExpired: () => prune(nowFn()),
    size: () => buckets.size
  };
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve) => {
    const contentLengthHeader = req.headers && req.headers['content-length'];
    if (typeof contentLengthHeader === 'string' && contentLengthHeader.trim() !== '') {
      const declaredLength = Number(contentLengthHeader);
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        resolve({
          ok: false,
          status: 413,
          error: 'Request body is too large.',
          closeConnection: true
        });
        return;
      }
    }

    // Handle pre-parsed bodies in serverless runtimes (e.g., Vercel)
    if (req.body !== undefined) {
      if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
        const byteLen = Buffer.isBuffer(req.body)
          ? req.body.length
          : Buffer.byteLength(req.body, 'utf8');
        if (byteLen > maxBytes) {
          resolve({ ok: false, status: 413, error: 'Request body is too large.' });
          return;
        }
        try {
          const parsed = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body);
          resolve({ ok: true, data: parsed });
        } catch {
          resolve({ ok: false, status: 400, error: 'Invalid JSON request body.' });
        }
        return;
      }

      if (req.body !== null && typeof req.body === 'object') {
        try {
          const serialized = JSON.stringify(req.body);
          if (Buffer.byteLength(serialized, 'utf8') > maxBytes) {
            resolve({ ok: false, status: 413, error: 'Request body is too large.' });
            return;
          }
          resolve({ ok: true, data: req.body });
        } catch {
          resolve({ ok: false, status: 400, error: 'Invalid JSON request body.' });
        }
        return;
      }

      resolve({ ok: false, status: 400, error: 'Invalid JSON request body.' });
      return;
    }

    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    function finish(result) {
      if (settled) return;
      settled = true;
      resolve(result);
    }

    req.on('data', (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        if (typeof req.pause === 'function') {
          req.pause();
        }
        finish({
          ok: false,
          status: 413,
          error: 'Request body is too large.',
          closeConnection: true
        });
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      const rawText = Buffer.concat(chunks, totalBytes).toString('utf8');
      if (rawText.trim().length === 0) {
        finish({ ok: false, status: 400, error: 'Invalid JSON request body.' });
        return;
      }
      try {
        finish({ ok: true, data: JSON.parse(rawText) });
      } catch {
        finish({ ok: false, status: 400, error: 'Invalid JSON request body.' });
      }
    });

    req.on('error', () => {
      finish({ ok: false, status: 400, error: 'Could not read request body.' });
    });
  });
}

function getSocketRateLimitKey(req) {
  return req && req.socket && typeof req.socket.remoteAddress === 'string'
    ? req.socket.remoteAddress
    : 'unknown';
}

async function handleSendRequest(req, res, options = {}) {
  const method = (req.method || '').toUpperCase();
  if (method !== 'POST') {
    sendJson(
      res,
      405,
      { ok: false, error: 'Method not allowed.' },
      { Allow: 'POST' }
    );
    return;
  }

  const contentType = req.headers && req.headers['content-type'];
  if (!isJsonContentType(contentType)) {
    sendJson(res, 400, { ok: false, error: 'Content-Type must be application/json.' });
    return;
  }

  const rateLimiter = options.rateLimiter;
  if (rateLimiter && typeof rateLimiter.check === 'function') {
    const rateResult = rateLimiter.check(getSocketRateLimitKey(req));
    if (!rateResult.allowed) {
      sendJson(
        res,
        429,
        { ok: false, error: 'Too many messages sent. Please wait a minute and try again.' },
        { 'Retry-After': String(rateResult.retryAfterSeconds) }
      );
      return;
    }
  }

  const bodyResult = await readJsonBody(req, options.maxBodyBytes || MAX_BODY_BYTES);
  if (!bodyResult.ok) {
    const extraHeaders = bodyResult.closeConnection ? { Connection: 'close' } : {};
    sendJson(res, bodyResult.status, { ok: false, error: bodyResult.error }, extraHeaders);
    return;
  }

  const messageResult = validateMessage(bodyResult.data);
  if (!messageResult.ok) {
    sendJson(res, 400, { ok: false, error: messageResult.error });
    return;
  }

  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || null;
  const intel = bodyResult.data && typeof bodyResult.data.intel === "object" ? bodyResult.data.intel : null;

  const sendResult = await sendToDiscordWebhook(messageResult.message, intel, ip, {
    webhookUrl: options.webhookUrl,
    allowLocalTestUrl: options.allowLocalTestUrl,
    webhookFetch: options.webhookFetch,
    timeoutMs: options.timeoutMs,
    now: options.now,
    onInternalError: options.onInternalError
  });

  if (!sendResult.ok) {
    sendJson(res, sendResult.status, { ok: false, error: sendResult.error });
    return;
  }

  sendJson(res, 200, { ok: true });
}

module.exports = {
  ALLOWED_DISCORD_HOSTS,
  WEBHOOK_PATH_REGEX,
  MAX_MESSAGE_LENGTH,
  MAX_BODY_BYTES,
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  SECURITY_HEADERS,
  applySecurityHeaders,
  sendJson,
  sanitizeErrorMessage,
  validateWebhookUrl,
  isWebhookConfigured,
  isJsonContentType,
  validateMessage,
  buildDiscordPayload,
  sanitizeIntel,
  sendToDiscordWebhook,
  createRateLimiter,
  readJsonBody,
  handleSendRequest
};