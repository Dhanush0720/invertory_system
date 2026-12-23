// Turns "rice 40kg, oil 5L, 2 packs salt" (English or Telugu units) into structured entries.
const { unitOf, norm, convertQty } = require('./matcher');
const { wordsToDigits } = require('./spokenNumbers');
const cfg = require('../config');
const HttpError = require('./httpError');

const TELUGU_DIGITS = { '౦': '0', '౧': '1', '౨': '2', '౩': '3', '౪': '4', '౫': '5', '౬': '6', '౭': '7', '౮': '8', '౯': '9' };
const toAscii = (s) => s.replace(/[౦-౯]/g, (d) => TELUGU_DIGITS[d]);
const MEALS = { breakfast: 'BREAKFAST', tiffin: 'BREAKFAST', lunch: 'LUNCH', snack: 'SNACKS', snacks: 'SNACKS', dinner: 'DINNER' };

const parseQty = (s) => {
  if (/^\d+\/\d+$/.test(s)) { const [a, b] = s.split('/').map(Number); return b ? a / b : NaN; }
  return Number(s.replace(',', '.'));
};

function parseSegment(seg) {
  const s = seg.trim();
  if (!s) return null;
  if (/(^|\s)-\d/.test(s)) return { raw: s, error: 'quantity must be greater than 0' }; // "rice -5kg"
  // "<name> <qty><unit?>"  e.g. "rice 40kg", "oil: 5 L", "salt 1/2 kg"
  let m = s.match(/^(.+?)[\s:=\-]*(\d+(?:[.,]\d+)?|\d+\/\d+)\s*([^\d\s]*)$/u);
  if (m && /\p{L}/u.test(m[1])) {
    const unit = m[3] ? unitOf(m[3]) : '';
    if (m[3] && !unit) return { raw: s, error: `unknown unit "${m[3]}"` };
    return { raw: s, name: m[1].trim(), qty: parseQty(m[2]), unit: unit || '' };
  }
  // "<qty><unit?> <name>"  e.g. "40kg rice", "5 L oil", "2 tomato"
  m = s.match(/^(\d+(?:[.,]\d+)?|\d+\/\d+)\s*([^\d\s]*)\s+(?:of\s+)?(.+)$/u);
  if (m) {
    const unit = unitOf(m[2]);
    return unit
      ? { raw: s, name: m[3].trim(), qty: parseQty(m[1]), unit }
      : { raw: s, name: `${m[2]} ${m[3]}`.trim(), qty: parseQty(m[1]), unit: '' };
  }
  return { raw: s, error: 'no quantity found' };
}

// Spoken Telugu: meal words, and filler words that carry no item ("we used", "today", ...)
const TE_MEALS = { 'టిఫిన్': 'BREAKFAST', 'టిఫిను': 'BREAKFAST', 'ఉదయం': 'BREAKFAST', 'పొద్దున': 'BREAKFAST', 'మధ్యాహ్నం': 'LUNCH', 'మధ్యాహ్నము': 'LUNCH', 'లంచ్': 'LUNCH', 'స్నాక్స్': 'SNACKS', 'సాయంత్రం': 'SNACKS', 'రాత్రి': 'DINNER', 'డిన్నర్': 'DINNER' };
const TE_FILLER = new Set(['వాడాము', 'వాడాం', 'వాడినాము', 'వాడారు', 'వాడాను', 'వాడింది', 'వాడినవి', 'వాడకం', 'ఉపయోగించాము', 'ఉపయోగించాం', 'అయింది', 'అయ్యింది', 'అయినాయి', 'తీసుకున్నాం', 'తీసుకున్నాము', 'ఖర్చు', 'ఈరోజు', 'ఈ', 'రోజు', 'కోసం', 'కి', 'కు', 'లో', 'భోజనం', 'భోజనానికి', 'వంటకి', 'వంటకు']);
const COUNT_RE = /\d+(?:[.,]\d+)?|\d+\/\d+/g;

// "బియ్యం 40 కిలోలు నూనె 5 లీటర్లు" (no commas, as speech arrives) -> two segments.
function splitSpoken(seg) {
  const tokens = seg.split(/\s+/).filter(Boolean);
  if ((seg.match(COUNT_RE) || []).length < 2) return [seg];
  const isNum = (w) => /^(\d+(?:[.,]\d+)?|\d+\/\d+)$/.test(w);
  const parts = []; let cur = [];
  if (isNum(tokens[0])) {                       // "40 kg rice 5 l oil": cut before every number
    for (const w of tokens) { if (isNum(w) && cur.length) { parts.push(cur); cur = []; } cur.push(w); }
  } else {                                      // "rice 40 kg oil 5 l": cut after number (+unit)
    for (let i = 0; i < tokens.length; i++) {
      cur.push(tokens[i]);
      if (isNum(tokens[i])) {
        if (tokens[i + 1] && unitOf(tokens[i + 1])) cur.push(tokens[++i]);
        parts.push(cur); cur = [];
      }
    }
  }
  if (cur.length) { if (parts.length && !cur.some(isNum)) parts[parts.length - 1].push(...cur); else parts.push(cur); }
  return parts.map((p) => p.join(' '));
}

function parseUsageText(text) {
  let t = wordsToDigits(toAscii(String(text || ''))).replace(/^\s*(used|usage|use|consumed|issued|వాడకం|వాడినవి)\s*[:\-]?\s*/iu, '');
  let mealType;
  t = t.replace(/\b(breakfast|tiffin|lunch|snacks?|dinner)\b\s*[:\-]?/i, (w) => { mealType = MEALS[w.toLowerCase().replace(/[^a-z]/g, '')]; return ''; });
  t = t.split(/(\s+)/).map((w) => {
    if (TE_MEALS[w]) { mealType = mealType || TE_MEALS[w]; return ''; }
    return TE_FILLER.has(w) ? '' : w;
  }).join('');
  const segments = t.split(/[,\n;&]+|\s+(?:and|మరియు|ఇంకా|తర్వాత)\s+/i).map((x) => x.trim()).filter(Boolean).flatMap(splitSpoken);
  const entries = []; const problems = [];
  for (const seg of segments) {
    const p = parseSegment(seg);
    if (!p) continue;
    if (p.error || !Number.isFinite(p.qty) || p.qty <= 0) problems.push({ raw: p.raw, error: p.error || 'quantity must be greater than 0' });
    else entries.push(p);
  }
  return { mealType, entries, problems };
}

/** Free-text fallback (e.g. a sentence, or Telugu words). Returns the same shape as parseUsageText or null. */
const MAX_AI_ENTRIES = 20;
const MAX_AI_QTY = 5000;
async function parseWithGemini(text) {
  if (!process.env.GEMINI_API_KEY) return null;
  try {
    const { GoogleGenerativeAI } = require('@google/generative-ai');
    const model = new GoogleGenerativeAI(process.env.GEMINI_API_KEY).getGenerativeModel({ model: cfg.geminiModel, generationConfig: { responseMimeType: 'application/json' } });
    const prompt = `Extract kitchen ingredient usage from this message (English/Telugu/Hinglish). Return ONLY JSON: {"mealType":"BREAKFAST|LUNCH|SNACKS|DINNER|null","entries":[{"name":"english item name","qty":number,"unit":"kg|g|l|ml|pack|bag|nos|"}]}. Do not invent items.\nMessage: ${JSON.stringify(text)}`;
    const out = JSON.parse((await model.generateContent(prompt)).response.text());
    // The model's output is untrusted (the message text can contain prompt injection): keep only a small
    // number of entries with sane quantities. Every name is still matched against the real stock list later.
    const entries = (Array.isArray(out.entries) ? out.entries : []).slice(0, MAX_AI_ENTRIES)
      .filter((e) => e && typeof e.name === 'string' && e.name.length <= 60 && Number(e.qty) > 0 && Number(e.qty) <= MAX_AI_QTY).map((e) => ({ raw: `${e.name} ${e.qty}${e.unit || ''}`, name: String(e.name), qty: Number(e.qty), unit: unitOf(e.unit) || '' }));
    return { mealType: MEALS[String(out.mealType || '').toLowerCase()] || undefined, entries, problems: [] };
  } catch (e) {
    console.error('Gemini usage parse failed:', e.message);
    return null;
  }
}

async function transcribeAudio(buffer, mime) {
  if (!process.env.GEMINI_API_KEY) return null;
  try {
    const { GoogleGenerativeAI } = require('@google/generative-ai');
    const model = new GoogleGenerativeAI(process.env.GEMINI_API_KEY).getGenerativeModel({ model: cfg.geminiModel });
    const r = await model.generateContent([
      { inlineData: { data: buffer.toString('base64'), mimeType: mime.split(';')[0] } },
      { text: 'Transcribe this kitchen voice note exactly (English or Telugu). Write quantities as digits with units, e.g. "rice 40 kg". Return only the transcript.' }
    ]);
    return r.response.text().trim() || null;
  } catch (e) {
    console.error('Transcription failed:', e.message);
    return null;
  }
}

// Picking items off a list needs little "thinking", which is most of the wait. Models that do not know the setting
// answer 400 at once; that is remembered and they are asked without it. A slow answer is cut off, never waited for.
const AI_WAIT_MS = Number(process.env.GEMINI_TIMEOUT_MS) || 25000;
let quickThinking = true;
async function askQuickly(parts) {
  const { GoogleGenerativeAI } = require('@google/generative-ai');
  const until = Date.now() + AI_WAIT_MS;
  const ask = (extra) => new GoogleGenerativeAI(process.env.GEMINI_API_KEY)
    .getGenerativeModel({ model: cfg.geminiModel, generationConfig: { responseMimeType: 'application/json', temperature: 0, ...extra } }, { timeout: Math.max(1000, until - Date.now()) })
    .generateContent(parts);
  if (quickThinking) {
    try { return await ask({ thinkingConfig: { thinkingLevel: 'low' } }); } catch (e) {
      if (e.status !== 400 || !/thinking/i.test(e.message)) throw e;
      quickThinking = false;
    }
  }
  return ask({});
}
// What went wrong, for a screen that can act on it (503 = voice is off, so the app uses the phone's own speech).
function aiFailure(e) {
  if (/abort/i.test(`${e.name} ${e.message}`)) return new HttpError(504, 'The voice service is slow right now. Please try again.');
  if ([401, 403, 404, 429].includes(e.status) || /API[_ ]key/i.test(e.message)) return new HttpError(503, 'Voice understanding is not available on the server right now');
  return new HttpError(502, 'Could not understand the recording. Please try again.');
}

/**
 * Stock-aware parse for Quick Entry voice. Gemini hears the audio (or reads the text) WITH the real stock list,
 * so it picks items by id instead of guessing spellings: much more accurate for spoken Telugu than
 * speech-to-text followed by fuzzy matching. Returns { transcript, mealType, lines, problems } or null when
 * no Gemini key is set (callers then fall back to the local parser).
 * The model output is untrusted: ids must exist in `items`, quantities are bounded, units are re-checked.
 */
async function parseUsageWithStock({ text, audio, image, mime, forOrder = false, explain = false }, items) {
  if (!process.env.GEMINI_API_KEY || !items.length) return null;
  const ids = new Map(items.map((it, i) => [`i${i + 1}`, it]));
  const list = [...ids].map(([id, it]) => `${id} | ${it.name} | ${it.nameTelugu || '-'} | ${(it.aliases || []).join(', ') || '-'} | ${it.uom}`).join('\n');
  const prompt = `You help illiterate kitchen staff in a college hostel in Andhra Pradesh / Telangana ${forOrder ? 'say what must be BOUGHT from the shop for tomorrow ("రేపటికి పాలు యాభై లీటర్లు కావాలి" = 50 litres of milk needed)' : 'log what they used'}.
${image ? 'The photo shows a list written on paper, usually handwritten in Telugu, sometimes English or mixed. Read every line of it; amounts may be written as digits or Telugu words, and units may be abbreviated (కి/కిలో = kg, లీ = litre, ప్యాకెట్ = pack). In "transcript" write the text on the paper as written.' : audio ? 'The audio is a voice note, usually in Telugu (village or Hyderabad dialect), sometimes mixed with English or Hindi words.' : `The message is: ${JSON.stringify(String(text).slice(0, 1000))}`}
Staff say quantities in Telugu words: e.g. "నలభై కిలోలు" = 40 kg, "అర కిలో"/"అరకిలో" = 0.5 kg, "పావు కిలో" = 0.25 kg, "రెండున్నర" = 2.5, "కిలోన్నర" = 1.5 kg, "వంద గ్రాములు" = 100 g.
Local names: బియ్యం = rice, నూనె = oil, ఉప్పు = salt, కందిపప్పు = toor dal, పెసరపప్పు = moong dal, ఉల్లిపాయలు/ఉల్లి = onion, టమాటా = tomato, బంగాళదుంప/ఆలు = potato, పాలు = milk, పెరుగు = curd, చక్కెర/పంచదార = sugar, కారం = chilli powder, పసుపు = turmeric, గుడ్లు = eggs, చింతపండు = tamarind, అల్లం = ginger, వెల్లుల్లి = garlic, మిర్చి/పచ్చిమిర్చి = green chilli, కొత్తిమీర = coriander, కరివేపాకు = curry leaves.

STOCK LIST (id | English | Telugu | other names | unit):
${list}

Return ONLY JSON:
{"transcript":"what was said, written in Telugu script exactly as heard","mealType":"BREAKFAST|LUNCH|SNACKS|DINNER|null","entries":[{"id":"i3","qty":40,"unit":"kg|g|l|ml|pack|bag|nos|"}],"unclear":["words for things said that are NOT in the stock list, or where the amount was not clear"]}
Rules: use ONLY ids from the stock list. Never guess an amount: if no amount was said for an item, put it in "unclear". Leave unit "" if none was said. Ignore anything that is not ${forOrder ? 'an item to buy' : 'kitchen usage'}.`;
  try {
    const started = Date.now();
    const media = image || audio;
    const parts = media ? [{ inlineData: { data: media.toString('base64'), mimeType: String(mime || (image ? 'image/jpeg' : 'audio/webm')).split(';')[0] } }, { text: prompt }] : [prompt];
    const out = JSON.parse((await askQuickly(parts)).response.text());
    console.log(`Voice/order understanding took ${((Date.now() - started) / 1000).toFixed(1)}s`);
    const lines = []; const problems = []; const seen = new Set();
    for (const e of (Array.isArray(out.entries) ? out.entries : []).slice(0, forOrder ? 40 : MAX_AI_ENTRIES)) { // a written order list can be long
      const it = ids.get(String(e?.id));
      const qty = Number(e?.qty);
      if (!it || !(qty > 0) || qty > MAX_AI_QTY) continue;
      const unit = e.unit ? unitOf(String(e.unit)) : '';
      const c = convertQty(qty, unit || '', it.uom);
      if (!c.ok) { problems.push(`${it.nameTelugu || it.name}: ${c.error}`); continue; }
      const key = String(it._id);
      if (seen.has(key)) { lines.find((l) => String(l.item) === key).qtyUsed += c.qty; continue; } // said twice -> add up
      seen.add(key);
      lines.push({ item: it._id, name: it.name, nameTelugu: it.nameTelugu, category: it.category, uom: it.uom, qtyUsed: c.qty, available: it.quantity });
    }
    for (const u of (Array.isArray(out.unclear) ? out.unclear : []).slice(0, 10)) if (typeof u === 'string' && u.trim()) problems.push(u.trim().slice(0, 80));
    return {
      transcript: typeof out.transcript === 'string' ? out.transcript.slice(0, 500) : '',
      mealType: MEALS[String(out.mealType || '').toLowerCase()] || undefined,
      lines, problems
    };
  } catch (e) {
    console.error('Stock-aware usage parse failed:', e.message);
    if (explain) throw aiFailure(e);
    return null;
  }
}

module.exports = { parseUsageText, parseWithGemini, parseUsageWithStock, transcribeAudio, norm };
