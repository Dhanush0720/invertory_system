// Turns "rice 40kg, oil 5L, 2 packs salt" (English or Telugu units) into structured entries.
const { unitOf, norm } = require('./matcher');
const cfg = require('../config');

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

function parseUsageText(text) {
  let t = toAscii(String(text || '')).replace(/^\s*(used|usage|use|consumed|issued|వాడకం|వాడినవి)\s*[:\-]?\s*/iu, '');
  let mealType;
  t = t.replace(/\b(breakfast|tiffin|lunch|snacks?|dinner)\b\s*[:\-]?/i, (w) => { mealType = MEALS[w.toLowerCase().replace(/[^a-z]/g, '')]; return ''; });
  const segments = t.split(/[,\n;&]+|\s+and\s+/i).map((x) => x.trim()).filter(Boolean);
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

module.exports = { parseUsageText, parseWithGemini, transcribeAudio, norm };
