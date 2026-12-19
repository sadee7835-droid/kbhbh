'use strict';

const { createRateLimiter, handleSendRequest } = require('../lib/webhook');

// Best-effort in-memory sliding window per warm serverless instance.
// Raw socket addresses are HMAC-hashed in memory and never logged or stored.
const rateLimiter = createRateLimiter();

module.exports = async function handler(req, res) {
  await handleSendRequest(req, res, { rateLimiter });
};
