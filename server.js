'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {
  applySecurityHeaders,
  sendJson,
  isWebhookConfigured,
  createRateLimiter,
  handleSendRequest
} = require('./lib/webhook');

const DEFAULT_PUBLIC_DIR = path.resolve(__dirname, 'public');
const DEFAULT_ENV_PATH = path.resolve(__dirname, '.env');

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
});

/**
 * Tiny zero-dependency .env loader.
 * Does NOT override variables already present in process.env and never logs values.
 */
function loadDotEnv(envPath = DEFAULT_ENV_PATH) {
  let content;
  try {
    content = fs.readFileSync(envPath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return;
    }
    return;
  }

  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const line = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(process.env, key)) {
      continue;
    }

    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      const commentIndex = value.search(/\s+#/);
      if (commentIndex !== -1) {
        value = value.slice(0, commentIndex).trim();
      }
    }

    process.env[key] = value;
  }
}

function isContainedPath(rootDir, targetPath) {
  const rel = path.relative(rootDir, targetPath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function hasHiddenSegment(posixPath) {
  return posixPath
    .split('/')
    .some((segment) => segment.startsWith('.') && segment !== '' && segment !== '.');
}

function serveStaticFile(req, res, decodedPath, publicRoot, realPublicRoot) {
  const method = (req.method || '').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    sendJson(
      res,
      405,
      { ok: false, error: 'Method not allowed.' },
      { Allow: 'GET, HEAD' }
    );
    return;
  }

  const normalizedPosix = decodedPath === '/' ? '/index.html' : decodedPath;
  if (hasHiddenSegment(normalizedPosix)) {
    sendJson(res, 403, { ok: false, error: 'Forbidden.' });
    return;
  }

  const relativePath = normalizedPosix.replace(/^\/+/, '');
  const resolvedPath = path.resolve(publicRoot, relativePath);

  if (!isContainedPath(publicRoot, resolvedPath)) {
    sendJson(res, 403, { ok: false, error: 'Forbidden.' });
    return;
  }

  fs.stat(resolvedPath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      sendJson(res, 404, { ok: false, error: 'Not found.' });
      return;
    }

    fs.realpath(resolvedPath, (realErr, realTargetPath) => {
      if (realErr || !isContainedPath(realPublicRoot, realTargetPath)) {
        sendJson(res, 403, { ok: false, error: 'Forbidden.' });
        return;
      }

      const ext = path.extname(realTargetPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const isImage = ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp' || ext === '.gif' || ext === '.svg' || ext === '.ico';

      applySecurityHeaders(res);
      res.statusCode = 200;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', stats.size);
      res.setHeader('Cache-Control', isImage ? 'public, max-age=3600' : 'no-cache');

      if (method === 'HEAD') {
        res.end();
        return;
      }

      const stream = fs.createReadStream(realTargetPath);
      stream.on('error', () => {
        if (!res.headersSent) {
          sendJson(res, 404, { ok: false, error: 'Not found.' });
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
    });
  });
}

/**
 * Creates the HTTP server.
 * Note: `options.webhookUrl`, `options.allowLocalTestUrl`, and `options.webhookFetch`
 * are strictly internal helper arguments for automated testing — never sourced from
 * env vars or HTTP requests.
 */
function createServer(options = {}) {
  const publicRoot = path.resolve(options.publicDir || DEFAULT_PUBLIC_DIR);
  let realPublicRoot = publicRoot;
  try {
    realPublicRoot = fs.realpathSync(publicRoot);
  } catch {
    // Directory may be created later; fallback to resolved path
  }

  const rateLimiter = options.rateLimiter || createRateLimiter();

  const server = http.createServer(async (req, res) => {
    const rawUrl = typeof req.url === 'string' ? req.url : '/';

    // Reject raw null bytes, encoded null bytes, and backslash path separators up front
    if (
      rawUrl.includes('\0') ||
      /%00/i.test(rawUrl) ||
      rawUrl.includes('\\') ||
      /%5c/i.test(rawUrl)
    ) {
      sendJson(res, 400, { ok: false, error: 'Bad request.' });
      return;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(rawUrl, 'http://localhost');
    } catch {
      sendJson(res, 400, { ok: false, error: 'Bad request.' });
      return;
    }

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(parsedUrl.pathname);
    } catch {
      sendJson(res, 400, { ok: false, error: 'Bad request.' });
      return;
    }

    if (decodedPath.includes('\0') || decodedPath.includes('\\')) {
      sendJson(res, 400, { ok: false, error: 'Bad request.' });
      return;
    }

    // Check raw pathname before WHATWG URL normalization for encoded traversal markers
    const rawPathOnly = rawUrl.split('?')[0].split('#')[0];
    let rawDecodedPath;
    try {
      rawDecodedPath = decodeURIComponent(rawPathOnly);
    } catch {
      sendJson(res, 400, { ok: false, error: 'Bad request.' });
      return;
    }
    if (
      rawDecodedPath.includes('\0') ||
      rawDecodedPath.includes('\\') ||
      rawDecodedPath.split('/').includes('..')
    ) {
      sendJson(res, 403, { ok: false, error: 'Forbidden.' });
      return;
    }

    const method = (req.method || '').toUpperCase();

    if (decodedPath === '/api/health') {
      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(
          res,
          405,
          { ok: false, error: 'Method not allowed.' },
          { Allow: 'GET, HEAD' }
        );
        return;
      }

      const webhookConfigured = isWebhookConfigured(
        options.webhookUrl !== undefined ? options.webhookUrl : process.env.DISCORD_WEBHOOK_URL,
        { allowLocalTestUrl: options.allowLocalTestUrl === true }
      );
      if (method === 'HEAD') {
        applySecurityHeaders(res);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.statusCode = 200;
        res.end();
        return;
      }
      sendJson(res, 200, { ok: true, webhookConfigured });
      return;
    }

    if (decodedPath === '/api/send') {
      await handleSendRequest(req, res, {
        rateLimiter,
        webhookUrl: options.webhookUrl,
        allowLocalTestUrl: options.allowLocalTestUrl,
        webhookFetch: options.webhookFetch,
        timeoutMs: options.timeoutMs,
        now: options.now,
        onInternalError: options.onInternalError
      });
      return;
    }

    if (decodedPath.startsWith('/api/')) {
      sendJson(res, 404, { ok: false, error: 'Not found.' });
      return;
    }

    serveStaticFile(req, res, decodedPath, publicRoot, realPublicRoot);
  });

  // Never log IP addresses, headers, or message bodies anywhere.
  server.on('clientError', (_err, socket) => {
    if (socket.writable) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    }
  });

  return server;
}

if (require.main === module) {
  loadDotEnv(DEFAULT_ENV_PATH);

  const host = (process.env.HOST || '127.0.0.1').trim() || '127.0.0.1';
  const parsedPort = Number.parseInt(process.env.PORT || '3000', 10);
  const port = Number.isInteger(parsedPort) && parsedPort >= 0 && parsedPort <= 65535 ? parsedPort : 3000;

  const server = createServer();
  server.listen(port, host, () => {
    const address = server.address();
    const actualPort = address && typeof address === 'object' ? address.port : port;
    const displayHost = host.includes(':') ? `[${host}]` : host;
    const configured = isWebhookConfigured(process.env.DISCORD_WEBHOOK_URL);

    console.log(`Anonymous Q&A server listening at http://${displayHost}:${actualPort}`);
    if (configured) {
      console.log('Discord webhook: configured');
    } else {
      console.log('Discord webhook: pending (add DISCORD_WEBHOOK_URL to .env to enable sending)');
    }
  });
}

module.exports = {
  createServer,
  loadDotEnv
};
