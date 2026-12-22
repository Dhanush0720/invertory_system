// Handles every WhatsApp message people send to the business number.
const Staff = require('../models/Staff');
const Vendor = require('../models/Vendor');
const MessItem = require('../models/MessItem');
const MessConsumption = require('../models/MessConsumption');
const SupplierOrder = require('../models/SupplierOrder');
const InboxMessage = require('../models/InboxMessage');
const HttpError = require('./httpError');
const { sendText, notifyManager, normalizePhone, isManager, downloadMedia } = require('./whatsapp');
const { matchItem, convertQty } = require('./matcher');
const { parseUsageText, parseWithGemini, transcribeAudio } = require('./parser');
const { applyConsumption } = require('./consumption');
const { checkIn, requestLeave } = require('./attendance');
const orders = require('./orders');
const { handleOrderList, orderText } = require('./orderList');
const { sendDigest } = require('./digest');
const { minutesNow, isWorkHours } = require('./time');

const STR = {
  en: {
    checkin: ({ time }) => `✅ Checked in at ${time}. Have a good shift.`,
    checkinLate: ({ time }) => `⚠️ Checked in late at ${time}.`,
    leave: ({ from, to }) => `📝 Leave request sent to the manager (${from}${to !== from ? ` to ${to}` : ''}). You will get a reply here.`,
    noted: () => '👍 Noted. The manager will see it in the morning summary.',
    urgentNoted: () => '🚨 Marked urgent. The manager has been alerted.',
    usageOk: () => '✅ Logged:',
    usageFail: () => '❌ Nothing was logged. Fix and send again:',
    undoOk: () => '↩️ Last entry cancelled and stock restored.',
    undoNone: () => 'No recent entry from you to undo (only the last 30 minutes can be undone).',
    voiceFail: () => 'I could not understand that voice note. Please type it, e.g. "rice 40kg, oil 5L".',
    unknown: () => 'This number is not registered. Please ask the manager to add you.',
    help: () => 'Send:\n• *IN* to check in\n• *rice 40kg, oil 5L* to log kitchen usage\n• *LEAVE tomorrow reason*\n• *STOCK rice* to see stock\n• *UNDO* to cancel your last entry\n• *URGENT ...* for emergencies\n• *ORDER tomato 10kg, milk 20L*, or a photo of the written list, to order tomorrow\'s vegetables and dairy'
  },
  te: {
    checkin: ({ time }) => `✅ హాజరు నమోదు అయింది (${time}). శుభ దినం.`,
    checkinLate: ({ time }) => `⚠️ ఆలస్యంగా హాజరు నమోదు అయింది (${time}).`,
    leave: ({ from, to }) => `📝 సెలవు అభ్యర్థన మేనేజర్‌కు పంపబడింది (${from}${to !== from ? ` నుండి ${to}` : ''}).`,
    noted: () => '👍 మీ సందేశం నమోదు అయింది. ఉదయం మేనేజర్ చూస్తారు.',
    urgentNoted: () => '🚨 అత్యవసరంగా గుర్తించబడింది. మేనేజర్‌కు తెలియజేయబడింది.',
    usageOk: () => '✅ నమోదు అయింది:',
    usageFail: () => '❌ ఏదీ నమోదు కాలేదు. సరిచేసి మళ్లీ పంపండి:',
    undoOk: () => '↩️ చివరి నమోదు రద్దు చేయబడింది, స్టాక్ తిరిగి చేర్చబడింది.',
    undoNone: () => 'రద్దు చేయడానికి గత 30 నిమిషాల్లో మీ నమోదు ఏదీ లేదు.',
    voiceFail: () => 'వాయిస్ నోట్ అర్థం కాలేదు. దయచేసి టైప్ చేయండి, ఉదా: "rice 40kg, oil 5L".',
    unknown: () => 'ఈ నంబర్ నమోదు కాలేదు. మేనేజర్‌ను సంప్రదించండి.',
    help: () => 'పంపండి:\n• *IN* హాజరు కోసం\n• *rice 40kg, oil 5L* వాడకం నమోదు కోసం\n• *LEAVE రేపు కారణం*\n• *STOCK rice* స్టాక్ చూడటానికి\n• *UNDO* చివరి నమోదు రద్దు\n• *URGENT ...* అత్యవసరం\n• *ORDER టమాటా 10 కిలోలు, పాలు 20 లీటర్లు*, లేదా రాసిన జాబితా ఫోటో, రేపటి కూరగాయలు/పాల ఆర్డర్ కోసం'
  }
};
const tr = (lang, key, vars = {}) => (STR[lang] || STR.en)[key](vars);

const CHECKIN_WORDS = new Set(['in', 'present', 'checkin', 'check-in', 'check', 'here', 'హాజరు', 'వచ్చాను']);
const URGENT_RE = /\b(urgent|emergency|asap|fire|accident|ambulance)\b|తక్షణం|అత్యవసరం/i;
const YES_RE = /^(yes|y|ok|okay|confirm|confirmed|done|sure|ఓకే|అవును)\b/i;

const seen = new Set();
const isDuplicate = (id) => {
  if (!id) return false;
  if (seen.has(id)) return true;
  seen.add(id); if (seen.size > 1000) seen.delete(seen.values().next().value);
  return false;
};
const reply = (to, text) => sendText(to, text).catch((e) => console.error('reply failed:', e.message));
const inferMeal = () => { const m = minutesNow(); return m < 630 ? 'BREAKFAST' : m < 930 ? 'LUNCH' : m < 1110 ? 'SNACKS' : 'DINNER'; };
const stash = (data) => InboxMessage.create(data);

async function handleUsage(from, who, parsed, lang) {
  const items = await MessItem.find();
  const lines = []; const problems = parsed.problems.map((p) => `• "${p.raw}": ${p.error}`);
  for (const e of parsed.entries) {
    const m = matchItem(e.name, items);
    if (!m) { problems.push(`• "${e.name}": not found in stock list`); continue; }
    if (m.ambiguous) { problems.push(`• "${e.name}": which one? ${m.ambiguous.map((i) => i.name).join(' / ')}`); continue; }
    const c = convertQty(e.qty, e.unit, m.item.uom);
    if (!c.ok) { problems.push(`• "${e.raw}": ${c.error}`); continue; }
    lines.push({ item: m.item._id, qtyUsed: c.qty, label: m.item.name, uom: m.item.uom });
  }
  if (problems.length) return reply(from, `${tr(lang, 'usageFail')}\n${problems.join('\n')}`);
  try {
    await applyConsumption({ mealType: parsed.mealType || inferMeal(), itemsUsed: lines, issuedBy: who, particulars: `wa:${from}`, source: 'whatsapp' });
  } catch (e) {
    if (e instanceof HttpError) return reply(from, `${tr(lang, 'usageFail')}\n• ${e.message}`);
    throw e;
  }
  const after = await MessItem.find({ _id: { $in: lines.map((l) => l.item) } });
  const left = new Map(after.map((i) => [String(i._id), i.quantity]));
  return reply(from, `${tr(lang, 'usageOk')}\n${lines.map((l) => `• ${l.label} ${l.qtyUsed} ${l.uom} (left ${Math.round(left.get(String(l.item)) * 100) / 100})`).join('\n')}\n_UNDO to cancel_`);
}

async function handleUndo(from, lang) {
  const log = await MessConsumption.findOne({ source: 'whatsapp', particulars: `wa:${from}`, createdAt: { $gte: new Date(Date.now() - 30 * 60000) } }).sort({ createdAt: -1 });
  if (!log) return reply(from, tr(lang, 'undoNone'));
  const back = new Map();
  for (const u of log.itemsUsed) back.set(String(u.item), (back.get(String(u.item)) || 0) + u.qtyUsed);
  for (const s of log.spoilage || []) back.set(String(s.item), (back.get(String(s.item)) || 0) + s.qtySpoiled);
  for (const [id, q] of back) await MessItem.updateOne({ _id: id }, { $inc: { quantity: q } });
  await log.deleteOne();
  return reply(from, tr(lang, 'undoOk'));
}

async function handleManagerCommand(from, t) {
  let m = t.match(/^(approve|reject|cancel)\s+(ord-[\w-]+)/i);
  if (m) {
    const order = await SupplierOrder.findOne({ code: new RegExp(`^${m[2]}$`, 'i') });
    if (!order) return reply(from, `Order ${m[2]} not found.`), true;
    try {
      if (m[1].toLowerCase() === 'approve') { await orders.approveAndSend(order._id); await reply(from, `✅ ${order.code} sent to the supplier.`); }
      else { await orders.cancelOrder(order._id); await reply(from, `🚫 ${order.code} cancelled.`); }
    } catch (e) { await reply(from, `❌ ${e.message}`); }
    return true;
  }
  if (/^digest\b/i.test(t)) { await sendDigest(); return true; }
  return false;
}

async function handleVendorReply(from, vendor, text) {
  const order = await SupplierOrder.findOne({ vendor: vendor._id, status: 'sent' }).sort({ sentAt: -1 });
  if (order && YES_RE.test(text)) {
    await orders.confirmOrder(order._id);
    await notifyManager(`✅ ${vendor.name} confirmed order ${order.code}.`);
    return;
  }
  await stash({ fromPhone: from, fromName: vendor.name, body: text });
  await notifyManager(`💬 ${vendor.name}${order ? ` (re ${order.code})` : ''}: ${text.slice(0, 300)}`);
}

async function handleMessage(msg, contactName) {
  if (isDuplicate(msg.id)) return;
  const from = normalizePhone(msg.from);
  const [staff, vendor] = await Promise.all([Staff.findOne({ phone: from, isActive: true }), Vendor.findOne({ phone: from })]);
  const manager = isManager(from);
  const lang = staff?.language || 'en';
  const who = staff?.name || (manager ? 'Manager' : vendor?.name || contactName || from);

  // A photo from staff is tomorrow's order list, usually handwritten in Telugu on paper.
  if (msg.type === 'image') {
    if (vendor && !staff && !manager) return; // suppliers send bills and photos; nothing to do with them here
    if (!staff && !manager) return reply(from, tr('en', 'unknown'));
    await stash({ fromPhone: from, fromName: who, kind: 'text', body: `[photo of an order list]${msg.image?.caption ? ` ${msg.image.caption}` : ''}` });
    return reply(from, await handleOrderList({ who, lang, image: msg.image || {}, msgId: msg.id }));
  }

  let text = msg.type === 'text' ? msg.text?.body : msg.type === 'button' ? msg.button?.text : msg.type === 'interactive' ? (msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title) : null;
  let kind = 'text';
  if (msg.type === 'audio') {
    kind = 'voice';
    try {
      // OpenWA sends the voice note inline (base64); the Cloud API only sends an id to download.
      const { buffer, mime } = msg.audio.data
        ? { buffer: Buffer.from(msg.audio.data, 'base64'), mime: msg.audio.mime_type || 'audio/ogg' }
        : await downloadMedia(msg.audio.id);
      text = await transcribeAudio(buffer, mime);
    } catch (e) { console.error('voice failed:', e.message); }
    if (!text) { await stash({ fromPhone: from, fromName: who, kind, body: '[voice note, could not transcribe]' }); return reply(from, tr(lang, 'voiceFail')); }
  }
  text = (text || '').trim();
  if (!text) return;
  const lower = text.toLowerCase();
  const first = lower.split(/\s+/)[0];

  if (manager && await handleManagerCommand(from, text)) return;
  if (vendor && !staff && !manager) return handleVendorReply(from, vendor, text);
  if (!staff && !manager) { await stash({ fromPhone: from, fromName: who, kind, body: text }); return reply(from, tr('en', 'unknown')); }

  // "ORDER tomato 10kg, milk 20L" (or ఆర్డర్ ...): tomorrow's vegetable and dairy list, straight to the manager.
  const listText = orderText(text);
  if (listText !== null) return reply(from, await handleOrderList({ who, lang, text: listText, msgId: msg.id }));

  if (first === 'help' || first === '?') return reply(from, tr(lang, 'help'));
  if (first === 'undo') return handleUndo(from, lang);

  const stockQ = text.match(/^stock\s+(.+)/i);
  if (stockQ) {
    const m = matchItem(stockQ[1], await MessItem.find());
    if (!m) return reply(from, `"${stockQ[1]}" not found.`);
    if (m.ambiguous) return reply(from, `Which one? ${m.ambiguous.map((i) => i.name).join(' / ')}`);
    return reply(from, `${m.item.name}: ${Math.round(m.item.quantity * 100) / 100} ${m.item.uom} in stock`);
  }

  if (staff && CHECKIN_WORDS.has(lower)) {
    const r = await checkIn(staff);
    return reply(from, tr(lang, r.status === 'late' ? 'checkinLate' : 'checkin', { time: r.time }));
  }
  if (staff && /^(leave|సెలవు)\b/i.test(text)) {
    const r = await requestLeave(staff, text);
    return reply(from, tr(lang, 'leave', { from: r.from, to: r.to }));
  }
  if (URGENT_RE.test(text)) {
    await stash({ fromPhone: from, fromName: who, kind, body: text, urgent: true, afterHours: !isWorkHours() });
    await notifyManager(`🚨 *URGENT* from ${who}:\n${text.slice(0, 500)}`, { urgent: true });
    return reply(from, tr(lang, 'urgentNoted'));
  }

  let parsed = parseUsageText(text);
  if (!parsed.entries.length && !parsed.problems.length && /\d/.test(text) && text.length > 6) parsed = (await parseWithGemini(text)) || parsed;
  if (parsed.entries.length || (parsed.problems.length && /\d/.test(text))) return handleUsage(from, who, parsed, lang);

  await stash({ fromPhone: from, fromName: who, kind, body: text, afterHours: !isWorkHours() });
  await notifyManager(`💬 ${who}: ${text.slice(0, 300)}`); // sent now in work hours, parked for the morning summary otherwise
  return reply(from, tr(lang, 'noted'));
}

/** Entry point for the webhook payload. Never throws. */
async function handleWebhookBody(body) {
  for (const entry of body?.entry || []) for (const change of entry.changes || []) {
    const v = change.value || {};
    const names = new Map((v.contacts || []).map((c) => [c.wa_id, c.profile?.name]));
    for (const msg of v.messages || []) {
      try { await handleMessage(msg, names.get(msg.from)); } catch (e) { console.error('inbound handler error:', e); }
    }
  }
}

module.exports = { handleWebhookBody, handleMessage };
