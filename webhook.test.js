'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { describe, it } = require('node:test');

const {
  validateWebhookUrl,
  isWebhookConfigured,
  validateMessage,
  buildDiscordPayload,
  sanitizeErrorMessage,
  createRateLimiter,
  sendToDiscordWebhook,
  handleSendRequest
} = require('../lib/webhook');
const { createServer, loadDotEnv } = require('../server');
const apiSendHandler = require('../api/send');

function makeSyntheticDiscordUrl(host = 'discord.com', id = '123456789012345678', token = 'synth_test_token_only') {
  return `https://${host}/api/webhooks/${id}/${token}`;
}

function listenServer(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

function rawHttpRequest(baseUrl, requestPath, options = {}) {
  const url = new URL(baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: requestPath,
        method: options.method || 'GET',
        headers: options.headers || {}
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            text: Buffer.concat(chunks).toString('utf8')
          });
        });
      }
    );
    req.on('error', reject);
    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

function createMockRes() {
  const headers = {};
  let body = '';
  return {
    statusCode: 200,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    getHeader(name) {
      return headers[name.toLowerCase()];
    },
    end(chunk) {
      if (chunk !== undefined) {
        body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      }
    },
    getHeaders: () => headers,
    getBody: () => body
  };
}

describe('validateWebhookUrl', () => {
  it('accepts official Discord HTTPS webhook hosts', () => {
    for (const host of ['discord.com', 'discordapp.com', 'canary.discord.com', 'ptb.discord.com']) {
      const url = makeSyntheticDiscordUrl(host);
      const res = validateWebhookUrl(url);
      assert.equal(res.ok, true, `expected ${host} to be accepted`);
      assert.equal(res.url, url);
      assert.equal(isWebhookConfigured(url), true);
    }
  });

  it('rejects non-HTTPS, spoofs, credentials, query strings, fragments, ports, and bad paths', () => {
    const badUrls = [
      '',
      '   ',
      null,
      undefined,
      'http://discord.com/api/webhooks/123456/token_abc',
      'https://evil.example/api/webhooks/123456/token_abc',
      'https://discord.com.evil.example/api/webhooks/123456/token_abc',
      'https://sub.discord.com/api/webhooks/123456/token_abc',
      'https://discord.com:8443/api/webhooks/123456/token_abc',
      'https://user:pass@discord.com/api/webhooks/123456/token_abc',
      'https://discord.com/api/webhooks/123456/token_abc?wait=true',
      'https://discord.com/api/webhooks/123456/token_abc#frag',
      'https://discord.com/api/webhooks/notanumber/token_abc',
      'https://discord.com/api/webhooks/123456/bad/extra',
      'https://discord.com/api/webhooks/123456/..',
      'https://discord.com/api/webhooks/123456/tok..en',
      'https://discord.com/api/webhooks/123456/',
      'https://discord.com/other/path',
      'http://127.0.0.1:9999/api/webhooks/123456/local_token'
    ];
    for (const candidate of badUrls) {
      const res = validateWebhookUrl(candidate);
      assert.equal(res.ok, false, `expected ${String(candidate)} to be rejected`);
    }
  });

  it('allows localhost only when internal allowLocalTestUrl flag is true', () => {
    const localUrl = 'http://127.0.0.1:4567/api/webhooks/123456/local_test_tok';
    assert.equal(validateWebhookUrl(localUrl).ok, false);
    assert.equal(validateWebhookUrl(localUrl, { allowLocalTestUrl: true }).ok, true);
    assert.equal(
      validateWebhookUrl('http://192.168.1.1:4567/api/webhooks/123456/local_test_tok', {
        allowLocalTestUrl: true
      }).ok,
      false
    );
  });
});

describe('validateMessage & buildDiscordPayload', () => {
  it('accepts valid messages including emoji, newlines, and exact 1000-char limit', () => {
    assert.deepEqual(validateMessage({ message: '  hello\r\nworld! 👋  ' }), {
      ok: true,
      message: 'hello\nworld! 👋'
    });
    const exact = 'a'.repeat(1000);
    assert.equal(validateMessage({ message: exact }).ok, true);
  });

  it('rejects missing, non-string, empty, whitespace-only, control-only, and >1000-char messages', () => {
    const badPayloads = [
      null,
      [],
      {},
      { message: 123 },
      { message: null },
      { message: '' },
      { message: '   \n\t  ' },
      { message: '\u0000\u0007' },
      { message: 'x'.repeat(1001) }
    ];
    for (const payload of badPayloads) {
      assert.equal(validateMessage(payload).ok, false);
    }
  });

  it('strips stray null bytes inside otherwise valid messages', () => {
    const res = validateMessage({ message: 'hi\u0000there' });
    assert.deepEqual(res, { ok: true, message: 'hithere' });
  });

  it('builds Discord payload with allowed_mentions disabled and only message + timestamp', () => {
    const fixedDate = new Date('2026-01-02T03:04:05.678Z');
    const payload = buildDiscordPayload('@everyone hello', fixedDate);
    assert.deepEqual(payload.allowed_mentions, { parse: [] });
    assert.deepEqual(Object.keys(payload).sort(), ['allowed_mentions', 'embeds']);
    assert.equal(payload.embeds.length, 1);
    assert.equal(payload.embeds[0].description, '@everyone hello');
    assert.equal(payload.embeds[0].timestamp, '2026-01-02T03:04:05.678Z');
  });
});

describe('sanitizeErrorMessage', () => {
  it('redacts exact and generic webhook URLs', () => {
    const url = makeSyntheticDiscordUrl('discord.com', '9876543210', 'very_secret_tok');
    const sanitized = sanitizeErrorMessage(`fetch failed for ${url} (${encodeURIComponent(url)})`, url);
    assert.equal(sanitized.includes('very_secret_tok'), false);
    assert.equal(sanitized.includes('[REDACTED_WEBHOOK]'), true);
  });
});

describe('createRateLimiter', () => {
  it('allows 5 requests per 60s window and resets after window passes', () => {
    let clock = 1_000_000;
    const limiter = createRateLimiter({ maxRequests: 5, windowMs: 60_000, now: () => clock });
    for (let i = 0; i < 5; i += 1) {
      assert.equal(limiter.check('127.0.0.1').allowed, true);
      clock += 1000;
    }
    const blocked = limiter.check('127.0.0.1');
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds >= 1);

    // Different key stays independent
    assert.equal(limiter.check('127.0.0.2').allowed, true);

    // Advance past 60s from the first request
    clock += 56_000;
    assert.equal(limiter.check('127.0.0.1').allowed, true);
  });
});

describe('loadDotEnv', () => {
  it('parses comments, export, quotes, CRLF and preserves existing env vars', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anon-env-test-'));
    const envFile = path.join(tmpDir, '.env');
    fs.writeFileSync(
      envFile,
      [
        '# comment',
        'ANON_TEST_ONE="hello world"',
        "export ANON_TEST_TWO='single_quoted'",
        'ANON_TEST_THREE=plain # trailing comment',
        'ANON_TEST_EXISTING=from_file'
      ].join('\r\n'),
      'utf8'
    );

    const prevKeys = ['ANON_TEST_ONE', 'ANON_TEST_TWO', 'ANON_TEST_THREE', 'ANON_TEST_EXISTING'];
    process.env.ANON_TEST_EXISTING = 'already_set';
    delete process.env.ANON_TEST_ONE;
    delete process.env.ANON_TEST_TWO;
    delete process.env.ANON_TEST_THREE;

    try {
      loadDotEnv(envFile);
      loadDotEnv(path.join(tmpDir, 'does-not-exist.env'));
      assert.equal(process.env.ANON_TEST_ONE, 'hello world');
      assert.equal(process.env.ANON_TEST_TWO, 'single_quoted');
      assert.equal(process.env.ANON_TEST_THREE, 'plain');
      assert.equal(process.env.ANON_TEST_EXISTING, 'already_set');
    } finally {
      for (const k of prevKeys) {
        delete process.env[k];
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('HTTP server & mock Discord end-to-end', () => {
  it('serves health, security headers, delivers safely with zero metadata leakage, and handles errors', async () => {
    const received = [];
    let mockMode = '204';
    const leakedSecret = 'secret_webhook_tok_42';

    const mockDiscord = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const bodyText = Buffer.concat(chunks).toString('utf8');
        received.push({
          method: req.method,
          url: req.url,
          headers: req.headers,
          bodyText,
          body: bodyText ? JSON.parse(bodyText) : null
        });

        if (mockMode === '204') {
          res.statusCode = 204;
          res.end();
        } else if (mockMode === '200') {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end('{"id":"ok"}');
        } else if (mockMode === '500') {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'text/plain');
          res.end(`upstream failed for /api/webhooks/123456/${leakedSecret}`);
        } else if (mockMode === '302') {
          res.statusCode = 302;
          res.setHeader('Location', 'http://127.0.0.1:1/steal');
          res.end();
        }
      });
    });

    const tmpPublic = fs.mkdtempSync(path.join(os.tmpdir(), 'anon-public-test-'));
    const tmpOutside = fs.mkdtempSync(path.join(os.tmpdir(), 'anon-outside-test-'));
    fs.writeFileSync(path.join(tmpPublic, 'index.html'), '<!doctype html><title>ok</title>', 'utf8');
    fs.writeFileSync(path.join(tmpPublic, '.env'), 'SECRET=nope', 'utf8');
    fs.writeFileSync(path.join(tmpOutside, 'secret.txt'), 'top-secret', 'utf8');

    const mockBaseUrl = await listenServer(mockDiscord);
    const mockWebhookUrl = `${mockBaseUrl}/api/webhooks/123456/${leakedSecret}`;

    const appServer = createServer({
      publicDir: tmpPublic,
      webhookUrl: mockWebhookUrl,
      allowLocalTestUrl: true,
      rateLimiter: createRateLimiter({ maxRequests: 100, windowMs: 60_000 })
    });
    const appBaseUrl = await listenServer(appServer);

    try {
      // Health check + security headers
      const healthRes = await fetch(`${appBaseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      assert.deepEqual(await healthRes.json(), { ok: true, webhookConfigured: true });
      assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
      assert.equal(healthRes.headers.get('referrer-policy'), 'no-referrer');
      assert.match(healthRes.headers.get('content-security-policy'), /default-src 'self'/);
      assert.match(healthRes.headers.get('content-security-policy'), /script-src 'self'/);
      assert.match(healthRes.headers.get('content-security-policy'), /style-src 'self' https:\/\/fonts\.googleapis\.com/);

      // Method enforcement
      const badHealthMethod = await fetch(`${appBaseUrl}/api/health`, { method: 'POST' });
      assert.equal(badHealthMethod.status, 405);
      const badSendMethod = await fetch(`${appBaseUrl}/api/send`, { method: 'GET' });
      assert.equal(badSendMethod.status, 405);
      const unknownApi = await fetch(`${appBaseUrl}/api/nope`);
      assert.equal(unknownApi.status, 404);

      // Delivery on 204 with hostile mention text + visitor metadata headers
      const sendRes = await fetch(`${appBaseUrl}/api/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'User-Agent': 'SecretVisitorUA/9.9',
          Referer: 'https://private.example/secret-page',
          Cookie: 'session=should_never_leak',
          'X-Forwarded-For': '203.0.113.77',
          'X-Real-IP': '198.51.100.42',
          'X-Custom-Fingerprint': 'fp_abc123'
        },
        body: JSON.stringify({ message: '@everyone @here <@12345> hello!' })
      });
      assert.equal(sendRes.status, 200);
      assert.deepEqual(await sendRes.json(), { ok: true });
      assert.equal(received.length, 1);

      const forwarded = received[0];
      assert.equal(forwarded.method, 'POST');
      assert.equal(forwarded.url, `/api/webhooks/123456/${leakedSecret}`);
      assert.deepEqual(forwarded.body.allowed_mentions, { parse: [] });
      assert.equal(forwarded.body.embeds[0].description, '@everyone @here <@12345> hello!');
      assert.ok(!Number.isNaN(Date.parse(forwarded.body.embeds[0].timestamp)));

      // Zero metadata leakage in forwarded body or headers
      const headersWithoutHost = { ...forwarded.headers };
      delete headersWithoutHost.host;
      for (const secretValue of [
        'SecretVisitorUA/9.9',
        'private.example',
        'should_never_leak',
        '203.0.113.77',
        '198.51.100.42',
        'fp_abc123',
        '127.0.0.1'
      ]) {
        assert.equal(forwarded.bodyText.includes(secretValue), false, `body leaked ${secretValue}`);
        assert.equal(
          JSON.stringify(headersWithoutHost).includes(secretValue),
          false,
          `headers leaked ${secretValue}`
        );
      }
      assert.equal(forwarded.headers.cookie, undefined);
      assert.equal(forwarded.headers.referer, undefined);
      assert.equal(forwarded.headers['x-forwarded-for'], undefined);
      assert.equal(forwarded.headers['x-real-ip'], undefined);
      assert.equal(forwarded.headers['x-custom-fingerprint'], undefined);

      // Delivery on 200
      mockMode = '200';
      const send200 = await fetch(`${appBaseUrl}/api/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Second anonymous note' })
      });
      assert.equal(send200.status, 200);
      assert.deepEqual(await send200.json(), { ok: true });

      // Upstream 500 -> 502 with zero secret leakage
      mockMode = '500';
      const send500 = await fetch(`${appBaseUrl}/api/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'trigger 500' })
      });
      assert.equal(send500.status, 502);
      const err500Body = await send500.text();
      assert.equal(err500Body.includes(leakedSecret), false);
      assert.equal(err500Body.includes(mockWebhookUrl), false);
      assert.equal(JSON.parse(err500Body).ok, false);

      // Upstream 302 redirect -> blocked by redirect: 'error' -> 502
      mockMode = '302';
      const send302 = await fetch(`${appBaseUrl}/api/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'trigger 302' })
      });
      assert.equal(send302.status, 502);
      assert.equal((await send302.json()).ok, false);

      // Validation 400 errors
      const badContentType = await fetch(`${appBaseUrl}/api/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ message: 'hi' })
      });
      assert.equal(badContentType.status, 400);

      const badJson = await fetch(`${appBaseUrl}/api/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{not-json'
      });
      assert.equal(badJson.status, 400);

      const emptyMsg = await fetch(`${appBaseUrl}/api/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '   ' })
      });
      assert.equal(emptyMsg.status, 400);

      const tooLongMsg = await fetch(`${appBaseUrl}/api/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'a'.repeat(1001) })
      });
      assert.equal(tooLongMsg.status, 400);

      // Body > 16 KB -> 413 (declared Content-Length)
      const hugePayload = JSON.stringify({ message: 'hi', pad: 'x'.repeat(17 * 1024) });
      const res413Declared = await fetch(`${appBaseUrl}/api/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: hugePayload
      });
      assert.equal(res413Declared.status, 413);
      assert.equal((await res413Declared.json()).ok, false);

      // Body > 16 KB -> 413 (chunked without Content-Length)
      const res413Chunked = await rawHttpRequest(appBaseUrl, '/api/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Transfer-Encoding': 'chunked'
        },
        body: hugePayload
      });
      assert.equal(res413Chunked.status, 413);
      assert.equal(JSON.parse(res413Chunked.text).ok, false);

      // Static file OK + security headers
      const staticOk = await fetch(`${appBaseUrl}/`);
      assert.equal(staticOk.status, 200);
      assert.equal(staticOk.headers.get('x-content-type-options'), 'nosniff');
      assert.match(await staticOk.text(), /<title>ok<\/title>/);

      // Path traversal & dotfiles blocked
      for (const badPath of [
        '/../secret.txt',
        '/%2e%2e/secret.txt',
        '/%2e%2e%5csecret.txt',
        '/..\\secret.txt',
        '/index.html%00.png',
        '/.env'
      ]) {
        const res = await rawHttpRequest(appBaseUrl, badPath);
        assert.ok(
          [400, 403, 404].includes(res.status),
          `expected traversal ${badPath} to be blocked, got ${res.status}`
        );
        assert.equal(res.text.includes('SECRET=nope'), false);
        assert.equal(res.text.includes('top-secret'), false);
      }
      // Symlink containment check (skips gracefully if OS disallows unprivileged symlinks)
      let symlinkCreated = false;
      const symlinkPath = path.join(tmpPublic, 'escape.txt');
      try {
        fs.symlinkSync(path.join(tmpOutside, 'secret.txt'), symlinkPath);
        symlinkCreated = true;
      } catch (err) {
        if (!err || (err.code !== 'EPERM' && err.code !== 'EACCES')) {
          throw err;
        }
      }
      if (symlinkCreated) {
        const symRes = await rawHttpRequest(appBaseUrl, '/escape.txt');
        assert.equal(symRes.status, 403);
        assert.equal(symRes.text.includes('top-secret'), false);
      }
    } finally {
      await closeServer(appServer);
      await closeServer(mockDiscord);
      fs.rmSync(tmpPublic, { recursive: true, force: true });
      fs.rmSync(tmpOutside, { recursive: true, force: true });
    }
  });

  it('enforces 429 rate limit, 503 unconfigured/invalid URL, and network error redaction', async () => {
    // 503 when unconfigured
    const unconfiguredServer = createServer({
      webhookUrl: '',
      rateLimiter: createRateLimiter({ maxRequests: 5, windowMs: 60_000 })
    });
    const unconfiguredUrl = await listenServer(unconfiguredServer);
    try {
      const health = await fetch(`${unconfiguredUrl}/api/health`);
      assert.deepEqual(await health.json(), { ok: true, webhookConfigured: false });

      const sendUnconf = await fetch(`${unconfiguredUrl}/api/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'hello' })
      });
      assert.equal(sendUnconf.status, 503);
      assert.equal((await sendUnconf.json()).ok, false);
    } finally {
      await closeServer(unconfiguredServer);
    }

    // 503 when invalid non-Discord URL without allowLocalTestUrl
    const badHostServer = createServer({
      webhookUrl: 'http://127.0.0.1:9999/api/webhooks/123456/nope_secret',
      allowLocalTestUrl: false
    });
    const badHostUrl = await listenServer(badHostServer);
    try {
      const res = await fetch(`${badHostUrl}/api/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'hello' })
      });
      assert.equal(res.status, 503);
      const bodyText = await res.text();
      assert.equal(bodyText.includes('nope_secret'), false);
    } finally {
      await closeServer(badHostServer);
    }

    // Rate limit 5 msgs / 60s -> 6th returns 429 with Retry-After
    const rlServer = createServer({
      webhookUrl: makeSyntheticDiscordUrl(),
      webhookFetch: async () => ({ ok: true, status: 204, body: null }),
      rateLimiter: createRateLimiter({ maxRequests: 5, windowMs: 60_000 })
    });
    const rlUrl = await listenServer(rlServer);
    try {
      for (let i = 0; i < 5; i += 1) {
        const okRes = await fetch(`${rlUrl}/api/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: `msg ${i}` })
        });
        assert.equal(okRes.status, 200);
      }
      const res429 = await fetch(`${rlUrl}/api/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'msg 6' })
      });
      assert.equal(res429.status, 429);
      assert.ok(Number(res429.headers.get('retry-after')) >= 1);
      assert.equal((await res429.json()).ok, false);
    } finally {
      await closeServer(rlServer);
    }

    // Network error redaction
    const synthUrl = makeSyntheticDiscordUrl('discord.com', '111222333', 'redacted_token_xyz');
    let internalErr = '';
    const netFail = await sendToDiscordWebhook('hello', {
      webhookUrl: synthUrl,
      webhookFetch: async () => {
        throw new Error(`connect ECONNREFUSED ${synthUrl}`);
      },
      onInternalError: (msg) => {
        internalErr = msg;
      }
    });
    assert.equal(netFail.ok, false);
    assert.equal(netFail.status, 502);
    assert.equal(netFail.error.includes('redacted_token_xyz'), false);
    assert.equal(internalErr.includes('redacted_token_xyz'), false);
    assert.equal(internalErr.includes('[REDACTED_WEBHOOK]'), true);
  });

  it('api/send.js handles Vercel-style req/res and pre-parsed body via shared helper', async () => {
    const prevWebhook = process.env.DISCORD_WEBHOOK_URL;
    delete process.env.DISCORD_WEBHOOK_URL;
    try {
      // Non-POST -> 405
      const res405 = createMockRes();
      await apiSendHandler({ method: 'GET', headers: {} }, res405);
      assert.equal(res405.statusCode, 405);

      // Unconfigured with pre-parsed JSON body -> 503
      const res503 = createMockRes();
      await apiSendHandler(
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: { message: 'hello from vercel style' },
          socket: { remoteAddress: '127.0.0.1' }
        },
        res503
      );
      assert.equal(res503.statusCode, 503);
      assert.equal(JSON.parse(res503.getBody()).ok, false);

      // Pre-parsed body > 16 KB -> 413
      const res413 = createMockRes();
      await handleSendRequest(
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: { message: 'hi', pad: 'z'.repeat(17 * 1024) },
          socket: { remoteAddress: '127.0.0.2' }
        },
        res413
      );
      assert.equal(res413.statusCode, 413);

      // Pre-parsed valid JSON body -> 200 via mock webhookFetch
      const res200 = createMockRes();
      let calledPayload = null;
      await handleSendRequest(
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: { message: 'serverless ok' },
          socket: { remoteAddress: '127.0.0.3' }
        },
        res200,
        {
          webhookUrl: makeSyntheticDiscordUrl(),
          webhookFetch: async (_url, init) => {
            calledPayload = JSON.parse(init.body);
            return { ok: true, status: 204, body: null };
          }
        }
      );
      assert.equal(res200.statusCode, 200);
      assert.deepEqual(JSON.parse(res200.getBody()), { ok: true });
      assert.deepEqual(calledPayload.allowed_mentions, { parse: [] });
      assert.equal(calledPayload.embeds[0].description, 'serverless ok');
    } finally {
      if (prevWebhook !== undefined) {
        process.env.DISCORD_WEBHOOK_URL = prevWebhook;
      }
    }
  });
});
