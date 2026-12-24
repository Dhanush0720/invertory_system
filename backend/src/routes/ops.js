const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const MessItem = require('../models/MessItem');
const Alert = require('../models/Alert');
const InboxMessage = require('../models/InboxMessage');
const HttpError = require('../services/httpError');
const { route } = HttpError;
const { buildDigestData, digestText, sendDigest } = require('../services/digest');
const { avgDailyUsage, effectiveThreshold, runStockCheck } = require('../services/alertEngine');
const { buildForecast } = require('../services/forecast');
const multer = require('multer');
const { parseUsageText, parseUsageWithStock } = require('../services/parser');
const { matchItem, convertQty } = require('../services/matcher');
const { runDigestJob } = require('../jobs/agentJob');
const cfg = require('../config');
const { isValidObjectId } = require('../utils/validation');

const MANAGE = ['admin', 'staff', 'mess'];
const READ = [...MANAGE, 'viewer'];

// GET /api/ops/today  -> everything the "Today" page shows
router.get('/today', protect, authorize(...READ), route(async (req, res) => {
  const data = await buildDigestData();
  // Today is the kitchen screen: college-inventory alerts live on the Alerts page instead.
  const alerts = await Alert.find({ status: 'active', source: { $ne: 'item' }, item: null }).sort({ severity: 1, createdAt: -1 }).limit(20);
  // "configured" means a message can really go out now: Cloud API / CallMeBot keys, or an OpenWA that answers with a ready session.
  const ow = await require('../services/whatsapp').openwaStatus();
  const waConfigured = !!(cfg.wa.token && cfg.wa.phoneId) || !!cfg.wa.callmebotKey || ow.ready;
  res.json({ ...data, alerts, text: digestText(data), whatsapp: { configured: waConfigured, managerSet: !!cfg.managerPhone, openwaProblem: ow.configured && !ow.ready ? ow.error : null } });
}));

router.get('/inbox', protect, authorize(...READ), route(async (req, res) => {
  res.json(await InboxMessage.find(req.query.all === 'true' ? {} : { handled: false }).sort('-createdAt').limit(100));
}));
router.post('/inbox/:id/handled', protect, authorize(...MANAGE), route(async (req, res) => {
  if (!isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid id');
  res.json(await InboxMessage.findByIdAndUpdate(req.params.id, { $set: { handled: true } }, { returnDocument: 'after' }));
}));
router.post('/inbox/handled-all', protect, authorize(...MANAGE), route(async (req, res) => {
  const r = await InboxMessage.updateMany({ handled: false }, { $set: { handled: true } });
  res.json({ updated: r.modifiedCount });
}));

// GET /api/ops/stock-status -> every mess item with its effective reorder point and days of cover
router.get('/stock-status', protect, authorize(...READ), route(async (req, res) => {
  const [items, avg] = await Promise.all([MessItem.find().populate('vendor', 'name'), avgDailyUsage()]);
  res.json(items.map((i) => {
    const a = avg.get(String(i._id)); const t = effectiveThreshold(i, a);
    return { _id: i._id, name: i.name, uom: i.uom, quantity: i.quantity, avgDailyUse: a ? Math.round(a * 100) / 100 : null, reorderPoint: t.value, basis: t.basis, daysOfCover: a ? Math.round((i.quantity / a) * 10) / 10 : null, vendor: i.vendor?.name || null };
  }));
}));

router.get('/forecast', protect, authorize(...READ), route(async (req, res) => {
  res.json(await buildForecast({ students: req.query.students, days: Number(req.query.days) || 7 }));
}));

// Shape a line for the Quick Entry screen (Telugu name + category so staff who cannot read English see a picture and their word).
const lineOf = (it, qty) => ({ item: it._id, name: it.name, nameTelugu: it.nameTelugu, category: it.category, uom: it.uom, qtyUsed: qty, available: it.quantity });

function parseLocally(text, items) {
  const parsed = parseUsageText(text);
  const lines = []; const problems = parsed.problems.map((p) => `"${p.raw}": ${p.error}`);
  for (const e of parsed.entries) {
    const m = matchItem(e.name, items);
    if (!m) { problems.push(`"${e.name}": not found in stock list`); continue; }
    if (m.ambiguous) { problems.push(`"${e.name}": which one? ${m.ambiguous.map((i) => i.name).join(' / ')}`); continue; }
    const c = convertQty(e.qty, e.unit, m.item.uom);
    if (!c.ok) { problems.push(`"${e.raw}": ${c.error}`); continue; }
    lines.push(lineOf(m.item, c.qty));
  }
  return { mealType: parsed.mealType, lines, problems };
}

// POST /api/ops/parse-usage { text } -> same parser the WhatsApp bot uses, so the app can offer "type it like a message".
// When the quick parser cannot read it all (spoken Telugu, a full sentence), the stock-aware AI parser gets a try.
router.post('/parse-usage', protect, authorize(...MANAGE, 'mess_staff'), route(async (req, res) => {
  const text = String(req.body.text || '').slice(0, 2000);
  const items = await MessItem.find();
  const local = parseLocally(text, items);
  if (local.problems.length || !local.lines.length) {
    const ai = await parseUsageWithStock({ text, forOrder: req.body.purpose === 'order' }, items);
    if (ai && ai.lines.length && ai.problems.length <= local.problems.length) return res.json({ ...ai, mealType: ai.mealType || local.mealType, source: 'ai' });
  }
  res.json(local);
}));

// POST /api/ops/voice-usage (multipart "audio") -> Quick Entry by voice. The recording goes to Gemini together with
// the stock list; nothing is logged here, the staff member still confirms on screen.
const voiceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 }, // about 3 minutes of opus; the app stops recording at 60 s
  fileFilter: (req, file, cb) => cb(null, /^audio\/(webm|ogg|mp4|mpeg|aac|wav|x-m4a|m4a)(;|$)/.test(file.mimetype))
});
router.post('/voice-usage', protect, authorize(...MANAGE, 'mess_staff'), voiceUpload.single('audio'), route(async (req, res) => {
  if (!req.file || !req.file.buffer.length) throw new HttpError(400, 'No recording received');
  if (!process.env.GEMINI_API_KEY) throw new HttpError(503, 'Voice understanding is not set up on the server (GEMINI_API_KEY)');
  const items = await MessItem.find();
  if (!items.length) throw new HttpError(400, 'The stock list is empty. Add mess items first.');
  const out = await parseUsageWithStock({ audio: req.file.buffer, mime: req.file.mimetype, forOrder: req.body.purpose === 'order', explain: true }, items);
  if (!out) throw new HttpError(502, 'Could not understand the recording. Please try again.');
  res.json(out);
}));

router.post('/digest/send', protect, authorize('admin', 'mess'), route(async (req, res) => { res.json(await sendDigest()); }));
router.post('/agent/run', protect, authorize('admin', 'mess'), route(async (req, res) => { res.json({ stock: await runStockCheck(), digest: req.body?.digest ? await runDigestJob() : undefined }); }));

module.exports = router;
