// Incoming WhatsApp messages from the OpenWA gateway.
// OpenWA posts one signed JSON delivery per event. This turns a `message.received` delivery into the
// Meta Cloud API message shape that inbound.handleMessage() already understands, so both providers
// share the same check-in / stock / leave / urgent logic.
const crypto = require('node:crypto');

/** True when `header` is OpenWA's `sha256=<hex>` HMAC of the exact raw body bytes under `secret`. */
function signatureOk(rawBody, header, secret) {
  if (!secret || typeof header !== 'string') return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody || Buffer.alloc(0)).digest('hex');
  const a = Buffer.from(header), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b); // timingSafeEqual throws on unequal lengths
}

/**
 * Returns { msg, contactName } for a direct message a person sent to our number, or null for anything
 * to ignore: other events, another session, our own messages, groups, status posts and unsupported types.
 */
function fromOpenWA(body, expectedSessionId) {
  if (!body || body.event !== 'message.received') return null;
  if (expectedSessionId && body.sessionId !== expectedSessionId) return null;
  const d = body.data || {};
  if (!d.id || d.fromMe || d.isGroup || d.isStatusBroadcast) return null;

  // WhatsApp can name a sender by a privacy id (…@lid) instead of a phone number. OpenWA then adds the
  // phone as `senderPhone` (server setting RESOLVE_LID_TO_PHONE=true). Without a phone we cannot tell
  // who is writing, so the message is skipped rather than treated as an unknown number.
  const lid = d.isLidSender || /@lid$/i.test(String(d.from || ''));
  const from = String((lid ? d.senderPhone : d.from) || '').split('@')[0].replace(/\D/g, '');
  if (!from) return null;

  const msg = { id: `openwa:${d.id}`, from };
  if (d.type === 'audio' || d.type === 'voice') {
    // Voice notes up to 1 MB arrive inline as base64; a larger one has no data and gets the "please type it" reply.
    msg.type = 'audio';
    msg.audio = d.media && d.media.data ? { data: d.media.data, mime_type: d.media.mimetype } : {};
  } else if (d.type === 'image') {
    // A photo of a written order list. Up to 1 MB arrives inline; a larger one gets the "send it again" reply.
    msg.type = 'image';
    msg.image = d.media && d.media.data ? { data: d.media.data, mime_type: d.media.mimetype } : {};
    if (d.body) msg.image.caption = String(d.body).slice(0, 300);
  } else if (d.button && d.button.text) {
    msg.type = 'button';
    msg.button = { text: d.button.text };
  } else if (d.type === 'text') {
    msg.type = 'text';
    msg.text = { body: String(d.body || '') };
  } else {
    return null; // stickers, documents, videos… are ignored
  }
  const c = d.contact || {};
  return { msg, contactName: c.pushName || c.name || undefined };
}

module.exports = { signatureOk, fromOpenWA };
