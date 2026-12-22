const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const path = require('node:path');
const { signatureOk, fromOpenWA } = require('../services/openwaInbound');

const SID = '32f82217-837c-4217-b529-493b429d4c9d';
const delivery = (data, extra = {}) => ({ event: 'message.received', sessionId: SID, data: { id: 'false_919876543210@c.us_3EB0AA', from: '919876543210@c.us', type: 'text', body: 'IN', fromMe: false, isGroup: false, ...data }, ...extra });
const sign = (raw, secret) => 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');

test('signature: accepts the right HMAC, rejects wrong, missing, short or secret-less', () => {
  const raw = Buffer.from('{"a":1}');
  assert.equal(signatureOk(raw, sign(raw, 's3cret-value-1234'), 's3cret-value-1234'), true);
  assert.equal(signatureOk(raw, sign(raw, 'other-secret-1234'), 's3cret-value-1234'), false);
  assert.equal(signatureOk(Buffer.from('{"a":2}'), sign(raw, 's3cret-value-1234'), 's3cret-value-1234'), false);
  assert.equal(signatureOk(raw, undefined, 's3cret-value-1234'), false);
  assert.equal(signatureOk(raw, 'sha256=abc', 's3cret-value-1234'), false);
  assert.equal(signatureOk(raw, sign(raw, ''), ''), false);
});

test('text message becomes the Cloud API shape handleMessage reads', () => {
  const r = fromOpenWA(delivery({ contact: { pushName: 'Ravi' } }), SID);
  assert.deepEqual(r, { msg: { id: 'openwa:false_919876543210@c.us_3EB0AA', from: '919876543210', type: 'text', text: { body: 'IN' } }, contactName: 'Ravi' });
});

test('ignores other events, sessions, own, group and status messages, and unsupported types', () => {
  assert.equal(fromOpenWA(delivery({}, { event: 'message.ack' }), SID), null);
  assert.equal(fromOpenWA(delivery({}, { sessionId: 'another' }), SID), null);
  assert.equal(fromOpenWA(delivery({ fromMe: true }), SID), null);
  assert.equal(fromOpenWA(delivery({ isGroup: true, from: '120363000000000000@g.us' }), SID), null);
  assert.equal(fromOpenWA(delivery({ isStatusBroadcast: true }), SID), null);
  assert.equal(fromOpenWA(delivery({ type: 'image', body: 'photo' }), SID), null);
  assert.equal(fromOpenWA(null, SID), null);
  assert.ok(fromOpenWA(delivery({}, { sessionId: 'any' }), ''), 'no session filter when none is configured');
});

test('privacy-id senders use senderPhone, and are skipped without it', () => {
  assert.equal(fromOpenWA(delivery({ from: '123456789012345@lid', isLidSender: true, senderPhone: '919876543210' }), SID).msg.from, '919876543210');
  assert.equal(fromOpenWA(delivery({ from: '123456789012345@lid', isLidSender: true }), SID), null);
  assert.equal(fromOpenWA(delivery({ from: '123456789012345@lid' }), SID), null);
});

test('voice notes carry inline audio; oversized ones carry none; buttons keep their text', () => {
  const v = fromOpenWA(delivery({ type: 'voice', body: '', media: { mimetype: 'audio/ogg; codecs=opus', data: 'AAAA' } }), SID).msg;
  assert.deepEqual(v, { id: v.id, from: '919876543210', type: 'audio', audio: { data: 'AAAA', mime_type: 'audio/ogg; codecs=opus' } });
  assert.deepEqual(fromOpenWA(delivery({ type: 'audio', media: { mimetype: 'audio/ogg', omitted: true } }), SID).msg.audio, {});
  assert.deepEqual(fromOpenWA(delivery({ type: 'unknown', button: { id: 'b1', text: 'Yes' } }), SID).msg.button, { text: 'Yes' });
});

test('route: POST /api/whatsapp/openwa verifies the signature before handing the message on', async () => {
  process.env.OPENWA_WEBHOOK_SECRET = 'route-test-secret-123456';
  process.env.OPENWA_SESSION_ID = SID;
  // Stand-in for inbound.js so the route can be exercised without a database.
  const calls = [];
  const inboundPath = path.resolve(__dirname, '../services/inbound.js');
  require.cache[inboundPath] = { id: inboundPath, filename: inboundPath, loaded: true, exports: { handleWebhookBody: async () => {}, handleMessage: async (...a) => { calls.push(a); } } };
  delete require.cache[path.resolve(__dirname, '../config/index.js')];
  delete require.cache[path.resolve(__dirname, '../routes/whatsappRoutes.js')];
  const express = require('express');
  const app = express();
  app.use(express.json({ verify: (req, res, buf) => { if (req.originalUrl.startsWith('/api/whatsapp')) req.rawBody = buf; } }));
  app.use('/api/whatsapp', require('../routes/whatsappRoutes'));
  const server = app.listen(0);
  const url = `http://127.0.0.1:${server.address().port}/api/whatsapp/openwa`;
  const post = (raw, sig) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(sig ? { 'X-OpenWA-Signature': sig } : {}) }, body: raw });
  try {
    const raw = JSON.stringify(delivery({}));
    assert.equal((await post(raw)).status, 401);
    assert.equal((await post(raw, sign(raw, 'wrong-secret-value-0000'))).status, 401);
    assert.equal(calls.length, 0);
    assert.equal((await post(raw, sign(raw, process.env.OPENWA_WEBHOOK_SECRET))).status, 200);
    const ack = JSON.stringify(delivery({}, { event: 'message.ack' }));
    assert.equal((await post(ack, sign(ack, process.env.OPENWA_WEBHOOK_SECRET))).status, 200);
    await new Promise((r) => setImmediate(r));
    assert.equal(calls.length, 1, 'only the signed message.received is handled');
    assert.equal(calls[0][0].from, '919876543210');
    assert.equal(calls[0][0].text.body, 'IN');
  } finally {
    server.close();
  }
});
