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
const { parseUsageText } = require('../services/parser');
const { matchItem, convertQty } = require('../services/matcher');
const { runDigestJob } = require('../jobs/agentJob');
const cfg = require('../config');
const { isValidObjectId } = require('../utils/validation');

const MANAGE = ['admin', 'staff', 'mess'];
const READ = [...MANAGE, 'viewer'];

// GET /api/ops/today  -> everything the "Today" page shows
router.get('/today', protect, authorize(...READ), route(async (req, res) => {
  const data = await buildDigestData();
  const alerts = await Alert.find({ status: 'active' }).sort({ severity: 1, createdAt: -1 }).limit(20);
  const waConfigured = !!(cfg.wa.token && cfg.wa.phoneId) || !!cfg.wa.callmebotKey || !!(cfg.openwa && cfg.openwa.url && cfg.openwa.apiKey);
  res.json({ ...data, alerts, text: digestText(data), whatsapp: { configured: waConfigured, managerSet: !!cfg.managerPhone } });
}));

router.get('/inbox', protect, authorize(...READ), route(async (req, res) => {
  res.json(await InboxMessage.find(req.query.all === 'true' ? {} : { handled: false }).sort('-createdAt').limit(100));
}));
router.post('/inbox/:id/handled', protect, authorize(...MANAGE), route(async (req, res) => {
  if (!isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid id');
  res.json(await InboxMessage.findByIdAndUpdate(req.params.id, { $set: { handled: true } }, { new: true }));
}));
router.post('/inbox/handled-all', protect, authorize(...MANAGE), route(async (req, res) => {
  const r = await InboxMessage.updateMany({ handled: false }, { $set: { handled: true } });
  res.json({ updated: r.modifiedCount });
}));

// GET /api/ops/stock-status -> every mess item with its effective reorder point and days of cover
router.get('/stock-status', protect, authorize(...READ, 'mess_staff'), route(async (req, res) => {
  const [items, avg] = await Promise.all([MessItem.find().populate('vendor', 'name'), avgDailyUsage()]);
  res.json(items.map((i) => {
    const a = avg.get(String(i._id)); const t = effectiveThreshold(i, a);
    return { _id: i._id, name: i.name, uom: i.uom, quantity: i.quantity, avgDailyUse: a ? Math.round(a * 100) / 100 : null, reorderPoint: t.value, basis: t.basis, daysOfCover: a ? Math.round((i.quantity / a) * 10) / 10 : null, vendor: i.vendor?.name || null };
  }));
}));

router.get('/forecast', protect, authorize(...READ), route(async (req, res) => {
  res.json(await buildForecast({ students: req.query.students, days: Number(req.query.days) || 7 }));
}));

// POST /api/ops/parse-usage { text } -> same parser the WhatsApp bot uses, so the app can offer "type it like a message"
router.post('/parse-usage', protect, authorize(...MANAGE, 'mess_staff'), route(async (req, res) => {
  const parsed = parseUsageText(String(req.body.text || ''));
  const items = await MessItem.find();
  const lines = []; const problems = parsed.problems.map((p) => `"${p.raw}": ${p.error}`);
  for (const e of parsed.entries) {
    const m = matchItem(e.name, items);
    if (!m) { problems.push(`"${e.name}": not found in stock list`); continue; }
    if (m.ambiguous) { problems.push(`"${e.name}": which one? ${m.ambiguous.map((i) => i.name).join(' / ')}`); continue; }
    const c = convertQty(e.qty, e.unit, m.item.uom);
    if (!c.ok) { problems.push(`"${e.raw}": ${c.error}`); continue; }
    lines.push({ item: m.item._id, name: m.item.name, uom: m.item.uom, qtyUsed: c.qty, available: m.item.quantity });
  }
  res.json({ mealType: parsed.mealType, lines, problems });
}));

router.post('/digest/send', protect, authorize('admin', 'mess'), route(async (req, res) => { res.json(await sendDigest()); }));
router.post('/agent/run', protect, authorize('admin', 'mess'), route(async (req, res) => { res.json({ stock: await runStockCheck(), digest: req.body?.digest ? await runDigestJob() : undefined }); }));

module.exports = router;
