// Kitchen staff send tomorrow's vegetable and dairy list over WhatsApp: typed ("ORDER tomato 10kg, milk 20L")
// or as a photo of the list written on paper, usually in Telugu. It goes straight to the manager as orders
// waiting for approval (orders.requestOrder); nothing reaches a supplier until the manager approves it.
const MessItem = require('../models/MessItem');
const HttpError = require('./httpError');
const orders = require('./orders');
const { downloadMedia } = require('./whatsapp');
const { matchItem, convertQty } = require('./matcher');
const { parseUsageText, parseUsageWithStock } = require('./parser');

const ORDERABLE = new Set(['VEGETABLE', 'DAIRY']);
// "ORDER ...", "order: ...", "ఆర్డర్ ..." (JS \b does not work with Telugu letters, so the end is spelled out)
const ORDER_RE = /^\s*(?:order|ఆర్డర్)(?=$|[\s:\-])[\s:\-]*/iu;

const STR = {
  en: {
    sent: ({ day }) => `🛒 Order list for ${day} sent to the manager:`,
    skipped: () => '⚠️ Not ordered:',
    notVegDairy: () => 'only vegetables and dairy can be ordered here',
    none: () => '❌ Nothing was ordered. Send vegetables or dairy with amounts, e.g.\n*ORDER tomato 10kg, milk 20L*\nor a clear photo of the list.',
    tooBig: () => '📷 That photo is too large to read. Please send it again, or type the list: *ORDER tomato 10kg, milk 20L*',
    noReader: () => '📷 Photos cannot be read right now. Please type the list: *ORDER tomato 10kg, milk 20L*',
    unreadable: () => '📷 I could not read that photo. Please send a clearer photo, or type the list: *ORDER tomato 10kg, milk 20L*'
  },
  te: {
    sent: ({ day }) => `🛒 ${day} ఆర్డర్ జాబితా మేనేజర్‌కు పంపబడింది:`,
    skipped: () => '⚠️ ఆర్డర్ కాలేదు:',
    notVegDairy: () => 'కూరగాయలు, పాల ఉత్పత్తులు మాత్రమే ఇక్కడ ఆర్డర్ చేయవచ్చు',
    none: () => '❌ ఏదీ ఆర్డర్ కాలేదు. కూరగాయలు లేదా పాల ఉత్పత్తులు పరిమాణంతో పంపండి, ఉదా:\n*ORDER టమాటా 10 కిలోలు, పాలు 20 లీటర్లు*\nలేదా జాబితా ఫోటో స్పష్టంగా పంపండి.',
    tooBig: () => '📷 ఫోటో చాలా పెద్దది. మళ్లీ పంపండి, లేదా టైప్ చేయండి: *ORDER టమాటా 10 కిలోలు, పాలు 20 లీటర్లు*',
    noReader: () => '📷 ప్రస్తుతం ఫోటోలు చదవలేము. దయచేసి టైప్ చేయండి: *ORDER టమాటా 10 కిలోలు, పాలు 20 లీటర్లు*',
    unreadable: () => '📷 ఫోటో చదవలేకపోయాము. స్పష్టమైన ఫోటో పంపండి, లేదా టైప్ చేయండి: *ORDER టమాటా 10 కిలోలు, పాలు 20 లీటర్లు*'
  }
};
const tr = (lang, key, vars = {}) => (STR[lang] || STR.en)[key](vars);
const fmt = (n) => (Math.round(n * 100) / 100).toString();
const dmy = (day) => day.split('-').reverse().join('-');

/** The list part of "ORDER tomato 10kg, milk 20L", or null when the text is not an order list. */
function orderText(text) {
  const t = String(text || '');
  return ORDER_RE.test(t) ? t.replace(ORDER_RE, '') : null;
}

/** Typed list -> { lines: [{ item, qty }], problems: [string] } using the local parser, Gemini as fallback. */
async function readTypedList(text, items) {
  const parsed = parseUsageText(text);
  const lines = []; const problems = parsed.problems.map((p) => `${p.raw}: ${p.error}`);
  for (const e of parsed.entries) {
    const m = matchItem(e.name, items);
    if (!m) { problems.push(`${e.name}: not in the stock list`); continue; }
    if (m.ambiguous) { problems.push(`${e.name}: which one? ${m.ambiguous.map((i) => i.name).join(' / ')}`); continue; }
    const c = convertQty(e.qty, e.unit, m.item.uom);
    if (!c.ok) { problems.push(`${e.raw}: ${c.error}`); continue; }
    lines.push({ item: m.item, qty: c.qty });
  }
  // Telugu number words, sentences or unknown spellings: let the stock-aware reader try the whole message.
  if ((problems.length || !lines.length) && text.trim()) {
    const ai = await parseUsageWithStock({ text, forOrder: true }, items);
    if (ai && ai.lines.length) return fromAi(ai, items);
  }
  return { lines, problems };
}

function fromAi(ai, items) {
  const byId = new Map(items.map((i) => [String(i._id), i]));
  return { lines: ai.lines.map((l) => ({ item: byId.get(String(l.item)), qty: l.qtyUsed })).filter((l) => l.item), problems: ai.problems };
}

/**
 * Handle one order list. `image` is { data (base64) | id, mime_type } for a photo; otherwise `text` is the list.
 * Returns the reply for the staff member. `msgId` makes a re-delivered message create no second order.
 */
async function handleOrderList({ who, lang = 'en', text, image, msgId }) {
  const items = await MessItem.find();
  let read;
  if (image) {
    if (!image.data && !image.id) return tr(lang, 'tooBig');
    if (!process.env.GEMINI_API_KEY) return tr(lang, 'noReader');
    let buffer, mime;
    try {
      ({ buffer, mime } = image.data
        ? { buffer: Buffer.from(image.data, 'base64'), mime: image.mime_type }
        : await downloadMedia(image.id));
    } catch (e) { console.error('order photo download failed:', e.message); return tr(lang, 'unreadable'); }
    const ai = await parseUsageWithStock({ image: buffer, mime: image.mime_type || mime || 'image/jpeg', forOrder: true }, items);
    if (!ai) return tr(lang, 'unreadable');
    read = fromAi(ai, items);
  } else {
    read = await readTypedList(text || '', items);
  }

  // Only vegetables and dairy are ordered this way; anything else is pointed out, not dropped silently.
  const lines = []; const problems = [...read.problems];
  for (const l of read.lines) {
    if (!ORDERABLE.has(l.item.category)) { problems.push(`${l.item.nameTelugu || l.item.name}: ${tr(lang, 'notVegDairy')}`); continue; }
    const same = lines.find((x) => String(x.item._id) === String(l.item._id));
    if (same) same.qty += l.qty; else lines.push({ ...l });
  }
  const skipped = problems.length ? `\n\n${tr(lang, 'skipped')}\n${problems.map((p) => `• ${p}`).join('\n')}` : '';
  if (!lines.length) return `${tr(lang, 'none')}${skipped}`;

  let created;
  try {
    created = await orders.requestOrder({
      lines: lines.map((l) => ({ item: l.item._id, qty: l.qty })),
      user: { name: who },
      clientKey: msgId ? `wa:${msgId}` : undefined,
      unread: problems,
      via: image ? 'a photo on WhatsApp' : 'WhatsApp'
    });
  } catch (e) {
    if (e instanceof HttpError) return `❌ ${e.message}`;
    throw e;
  }
  const day = created[0]?.neededFor ? dmy(created[0].neededFor) : '';
  const list = lines.map((l) => `• ${l.item.nameTelugu || l.item.name}: ${fmt(l.qty)} ${l.item.uom}`).join('\n');
  return `${tr(lang, 'sent', { day })}\n${list}${skipped}`;
}

module.exports = { handleOrderList, orderText, ORDERABLE };
