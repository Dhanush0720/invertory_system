const cfg = require('../config');
const InboxMessage = require('../models/InboxMessage');
const { isWorkHours } = require('./time');

const normalizePhone = (p) => {
  const d = String(p || '').replace(/\D/g, '');
  return d.length === 10 ? cfg.defaultCountryCode + d : d;
};
const managerPhones = () => String(cfg.managerPhone || '').split(',').map(normalizePhone).filter(Boolean);
const isManager = (phone) => managerPhones().includes(normalizePhone(phone));

async function graphSend(payload) {
  const url = `https://graph.facebook.com/${cfg.wa.graphVersion}/${cfg.wa.phoneId}/messages`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.wa.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...payload })
  });
  const json = await res.json().catch(() => ({}));
  return { res, json };
}

/**
 * Send a WhatsApp text. Provider order: WhatsApp Cloud API -> CallMeBot (manager number only) -> log only.
 * Cloud API rejects free text outside the 24h customer window (error 131047); if a template is configured
 * (WA_TEMPLATE_NOTIFY, body = "... {{1}}") we retry with it.
 */
const outbox = []; // WA_DRY_RUN=true records messages here instead of sending (local dev and tests)

// Is the OpenWA gateway actually reachable with a ready session? Checked for real (not just "a URL is set"),
// cached for a minute. Note: OPENWA_URL=http://localhost:... only works when the backend runs on the same
// machine as OpenWA; a hosted backend (Render) needs a public address for it.
let openwaCache = { at: 0, value: null };
async function openwaStatus() {
  if (!(cfg.openwa && cfg.openwa.url && cfg.openwa.apiKey)) return { configured: false, ready: false };
  if (openwaCache.value && Date.now() - openwaCache.at < 60000) return openwaCache.value;
  let value;
  try {
    const res = await fetch(`${cfg.openwa.url}/api/sessions`, { headers: { 'X-API-Key': cfg.openwa.apiKey }, signal: AbortSignal.timeout(4000) });
    if (!res.ok) value = { configured: true, ready: false, error: `OpenWA answered HTTP ${res.status}` };
    else {
      const list = await res.json().catch(() => []);
      const sessions = Array.isArray(list) ? list : (list?.data || list?.sessions || []);
      const s = cfg.openwa.sessionId ? sessions.find((x) => x.id === cfg.openwa.sessionId) : sessions.find((x) => x.status === 'ready' || x.engineLoaded);
      value = s && (s.status === 'ready' || s.engineLoaded)
        ? { configured: true, ready: true }
        : { configured: true, ready: false, error: s ? `session "${s.name || s.id}" is ${s.status}` : 'no WhatsApp session is connected in OpenWA' };
    }
  } catch (e) {
    value = { configured: true, ready: false, error: `cannot reach OpenWA at ${cfg.openwa.url} (${e.name === 'TimeoutError' ? 'timed out' : e.message})` };
  }
  openwaCache = { at: Date.now(), value };
  return value;
}

async function sendText(to, body) {
  const phone = normalizePhone(to);
  if (!phone) return { ok: false, provider: 'none', error: 'no recipient' };
  if (process.env.WA_DRY_RUN === 'true') { outbox.push({ to: phone, body: String(body) }); return { ok: true, provider: 'dry-run' }; }

  // ── OpenWA Gateway (Open Source WhatsApp) ──
  if (cfg.openwa && cfg.openwa.url && cfg.openwa.apiKey) {
    try {
      let sessionId = cfg.openwa.sessionId;
      if (!sessionId) {
        const listRes = await fetch(`${cfg.openwa.url}/api/sessions`, {
          headers: { 'X-API-Key': cfg.openwa.apiKey }, signal: AbortSignal.timeout(5000)
        });
        const list = await listRes.json().catch(() => []);
        const sessions = Array.isArray(list) ? list : (list?.data || list?.sessions || []);
        const active = sessions.find(s => s.status === 'ready' || s.engineLoaded);
        if (active) sessionId = active.id;
        else console.error('OpenWA: no connected WhatsApp session, message not sent');
      }

      if (sessionId) {
        const chatId = phone.includes('@') ? phone : `${phone}@c.us`;
        const res = await fetch(`${cfg.openwa.url}/api/sessions/${sessionId}/messages/send-text`, {
          method: 'POST',
          headers: {
            'X-API-Key': cfg.openwa.apiKey,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ chatId, text: String(body) }),
          signal: AbortSignal.timeout(15000)
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok) return { ok: true, provider: 'openwa', id: json?.messageId };
        console.error('OpenWA send error:', json?.message || res.status);
      }
    } catch (e) {
      console.error('OpenWA request failed:', e.message);
    }
  }

  if (cfg.wa.token && cfg.wa.phoneId) {
    try {
      let { res, json } = await graphSend({ to: phone, type: 'text', text: { body: String(body).slice(0, 4000) } });
      if (!res.ok && json?.error?.code === 131047 && cfg.wa.templateName) {
        ({ res, json } = await graphSend({
          to: phone, type: 'template',
          template: {
            name: cfg.wa.templateName, language: { code: cfg.wa.templateLang },
            components: [{ type: 'body', parameters: [{ type: 'text', text: String(body).replace(/\s*\n+\s*/g, ' | ').slice(0, 900) }] }]
          }
        }));
      }
      if (res.ok) return { ok: true, provider: 'cloud', id: json?.messages?.[0]?.id };
      console.error('WhatsApp Cloud error:', json?.error?.message || res.status);
      return { ok: false, provider: 'cloud', error: json?.error?.message || `HTTP ${res.status}` };
    } catch (e) {
      console.error('WhatsApp Cloud request failed:', e.message);
      return { ok: false, provider: 'cloud', error: e.message };
    }
  }

  if (cfg.wa.callmebotKey && isManager(phone)) {
    try {
      const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(body)}&apikey=${encodeURIComponent(cfg.wa.callmebotKey)}`;
      const res = await fetch(url);
      return { ok: res.ok, provider: 'callmebot' };
    } catch (e) {
      return { ok: false, provider: 'callmebot', error: e.message };
    }
  }

  // Never log the text: it can hold a password reset code.
  console.log(`[whatsapp:not-configured] message to …${phone.slice(-4)} was not sent`);
  return { ok: false, provider: 'none', error: 'no WhatsApp provider configured' };
}

/**
 * Tell the manager something. Outside work hours only urgent messages ring his phone;
 * everything else is parked in the inbox and shows up in the morning digest.
 */
async function notifyManager(text, { urgent = false } = {}) {
  if (!urgent && !isWorkHours()) {
    await InboxMessage.create({ kind: 'system', body: text, afterHours: true });
    return { queued: true };
  }
  const results = [];
  for (const phone of managerPhones()) results.push(await sendText(phone, text));
  return { queued: false, results };
}

async function downloadMedia(mediaId) {
  const meta = await fetch(`https://graph.facebook.com/${cfg.wa.graphVersion}/${mediaId}`, { headers: { Authorization: `Bearer ${cfg.wa.token}` } }).then((r) => r.json());
  if (!meta.url) throw new Error('media url missing');
  const bin = await fetch(meta.url, { headers: { Authorization: `Bearer ${cfg.wa.token}` } });
  return { buffer: Buffer.from(await bin.arrayBuffer()), mime: meta.mime_type || 'audio/ogg' };
}

module.exports = { outbox, openwaStatus, sendText, notifyManager, normalizePhone, isManager, managerPhones, downloadMedia };
