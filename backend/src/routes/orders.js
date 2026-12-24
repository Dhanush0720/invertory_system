const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const SupplierOrder = require('../models/SupplierOrder');
const HttpError = require('../services/httpError');
const { route } = HttpError;
const orders = require('../services/orders');
const { buildForecast } = require('../services/forecast');
const { isValidObjectId, clientKeyOf } = require('../utils/validation');

const MANAGE = ['admin', 'mess'];
const READ = [...MANAGE, 'mess_staff', 'staff', 'viewer'];
const ORDER_STATUSES = SupplierOrder.schema.path('status').enumValues;
const needId = (req) => { if (!isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid id'); return req.params.id; };

router.get('/', protect, authorize(...READ), route(async (req, res) => {
  // Only accept known status values, so the query can never carry operators or objects.
  const q = ORDER_STATUSES.includes(req.query.status) ? { status: req.query.status } : {};
  const list = await SupplierOrder.find(q).sort('-createdAt').limit(100).populate('vendor', 'name phone');
  // Kitchen staff only follow their own lists here: what was asked for and how far it is, not prices or supplier contacts.
  if (req.user.role === 'mess_staff') {
    return res.json(list.filter((o) => o.requestedBy).map((o) => ({
      _id: o._id, code: o.code, status: o.status, requestedBy: o.requestedBy, neededFor: o.neededFor, createdAt: o.createdAt,
      lines: o.lines.map((l) => ({ item: l.item, name: l.name, qty: l.qty, uom: l.uom, qtyReceived: l.qtyReceived }))
    })));
  }
  // The exact supplier message goes along with waiting orders, so the manager can see it (or send it from their own WhatsApp).
  res.json(list.map((o) => ({ ...o.toObject(), ...(o.status === 'pending_approval' ? { message: orders.orderMessage(o) } : {}) })));
}));

// GET /api/orders/suggest?days=1  -> shortages grouped by supplier, ready to turn into orders
router.get('/suggest', protect, authorize(...MANAGE), route(async (req, res) => {
  const f = await buildForecast({ days: Number(req.query.days) || 1, students: req.query.students });
  const groups = new Map(); const noVendor = [];
  for (const r of f.results) {
    if (!(r.shortage > 0)) continue;
    if (!r.vendor?.id) { noVendor.push(r); continue; }
    const k = String(r.vendor.id);
    if (!groups.has(k)) groups.set(k, { vendor: r.vendor, lines: [] });
    groups.get(k).lines.push({ item: r.itemId, name: r.name, qty: r.shortage, uom: r.uom, estimatedCost: r.estimatedCost });
  }
  res.json({ headcount: f.headcount, dates: f.dates, suppliers: [...groups.values()], noVendor, unmatched: f.unmatched, warnings: f.results.filter((r) => r.warning).map((r) => ({ name: r.name, warning: r.warning })) });
}));

router.post('/', protect, authorize(...MANAGE), route(async (req, res) => {
  res.status(201).json(await orders.createOrder({ vendorId: req.body.vendorId, lines: req.body.lines, note: req.body.note, userId: req.user._id }));
}));
// Kitchen staff send tomorrow's list; the manager approves it before anything reaches a supplier.
router.post('/request', protect, authorize(...MANAGE, 'mess_staff'), route(async (req, res) => {
  res.status(201).json(await orders.requestOrder({ lines: req.body.lines, neededFor: req.body.neededFor, user: req.user, clientKey: clientKeyOf(req.user, req.body.clientId) }));
}));
router.put('/:id', protect, authorize(...MANAGE), route(async (req, res) => { res.json(await orders.updateOrder(needId(req), { vendorId: req.body.vendorId, lines: req.body.lines })); }));
router.post('/draft-from-forecast', protect, authorize(...MANAGE), route(async (req, res) => {
  const r = await orders.draftOrdersFromForecast({ days: Number(req.body?.days) || 1 });
  res.json({ created: r.created.length, noVendor: r.noVendor });
}));
router.post('/:id/approve', protect, authorize(...MANAGE), route(async (req, res) => { res.json(await orders.approveAndSend(needId(req), req.user._id, { manual: req.body?.manual === true })); }));
router.post('/:id/confirm', protect, authorize(...MANAGE), route(async (req, res) => { res.json(await orders.confirmOrder(needId(req))); }));
router.post('/:id/cancel', protect, authorize(...MANAGE), route(async (req, res) => { res.json(await orders.cancelOrder(needId(req))); }));
router.post('/:id/receive', protect, authorize(...MANAGE), route(async (req, res) => { res.json(await orders.receiveOrder(needId(req), req.body.receipts, req.user._id)); }));

module.exports = router;
