const crypto = require('node:crypto');
const express = require('express');
const router = express.Router();
const cfg = require('../config');
const { handleWebhookBody } = require('../services/inbound');

// Meta verifies the webhook once with a GET challenge.
router.get('/webhook', (req, res) => {
  const { 'hub.mode': mode, 'hub.verify_token': token, 'hub.challenge': challenge } = req.query;
  if (mode === 'subscribe' && cfg.wa.verifyToken && token === cfg.wa.verifyToken) {
    return res.status(200).type('text/plain').send(String(challenge || '')); // plain text: never reflect it as HTML
  }
  return res.sendStatus(403);
});

function signatureOk(req) {
  // Fail closed: without WA_APP_SECRET nobody can prove a message came from Meta, so anyone could
  // impersonate staff and change stock. Unsigned traffic is allowed only for local testing, and only
  // when explicitly opted in (never in production).
  if (!cfg.wa.appSecret) return process.env.NODE_ENV !== 'production' && process.env.WA_ALLOW_UNSIGNED_WEBHOOK === 'true';
  const given = String(req.headers['x-hub-signature-256'] || '');
  const expected = 'sha256=' + crypto.createHmac('sha256', cfg.wa.appSecret).update(req.rawBody || Buffer.alloc(0)).digest('hex');
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

router.post('/webhook', (req, res) => {
  if (!signatureOk(req)) return res.sendStatus(401);
  res.sendStatus(200); // acknowledge fast; Meta retries if we are slow
  handleWebhookBody(req.body).catch((e) => console.error('webhook processing failed:', e));
});

module.exports = router;
