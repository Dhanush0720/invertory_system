const mongoose = require('mongoose');
const SupplierOrder = require('../models/SupplierOrder');
const MessItem = require('../models/MessItem');
const MessPurchase = require('../models/MessPurchase');
const Vendor = require('../models/Vendor');
const HttpError = require('./httpError');
const cfg = require('../config');
const { sendText } = require('./whatsapp');
const { todayStr } = require('./time');
const { buildForecast } = require('./forecast');

async function nextCode() {
  const day = todayStr().replace(/-/g, '').slice(2);
  const n = await SupplierOrder.countDocuments({ code: new RegExp(`^ORD-${day}-`) });
  return `ORD-${day}-${n + 1}`;
}

async function createOrder({ vendorId, lines, note, userId }) {
  if (!mongoose.isValidObjectId(vendorId)) throw new HttpError(400, 'Choose a supplier');
  if (!Array.isArray(lines) || !lines.length) throw new HttpError(400, 'Add at least one item');
  const items = await MessItem.find({ _id: { $in: lines.map((l) => l.item).filter((x) => mongoose.isValidObjectId(x)) } });
  const byId = new Map(items.map((i) => [String(i._id), i]));
  const clean = lines.map((l) => {
    const it = byId.get(String(l.item));
    const qty = Number(l.qty);
    if (!it) throw new HttpError(400, 'Unknown item in order');
    if (!Number.isFinite(qty) || qty <= 0) throw new HttpError(400, `Quantity for ${it.name} must be greater than 0`);
    return { item: it._id, name: it.name, qty, uom: it.uom, unitPrice: Number(l.unitPrice) >= 0 ? Number(l.unitPrice) : it.costPerUnit || 0 };
  });
  for (let attempt = 0; attempt < 5; attempt++) {
    try { return await SupplierOrder.create({ code: await nextCode(), vendor: vendorId, lines: clean, note, createdBy: userId }); }
    catch (e) { if (e.code !== 11000) throw e; }
  }
  throw new HttpError(500, 'Could not allocate an order number, try again');
}

/** One draft order per supplier from tomorrow-morning's shortages. Safe to run repeatedly. */
async function draftOrdersFromForecast({ days = 1 } = {}) {
  const { results } = await buildForecast({ days });
  const byVendor = new Map(); const noVendor = [];
  for (const r of results) {
    if (!r.shortage || r.shortage <= 0) continue;
    if (!r.vendor?.id) { noVendor.push(r.name); continue; }
    const k = String(r.vendor.id);
    byVendor.set(k, [...(byVendor.get(k) || []), { item: r.itemId, qty: r.shortage }]);
  }
  const created = [];
  for (const [vendorId, lines] of byVendor) {
    const exists = await SupplierOrder.exists({ vendor: vendorId, status: 'pending_approval' });
    if (exists) continue;
    created.push(await createOrder({ vendorId, lines, note: 'Auto-drafted from menu forecast' }));
  }
  return { created, noVendor };
}

const fmt = (n) => (Math.round(n * 100) / 100).toString();
function orderMessage(order) {
  const lines = order.lines.map((l) => `• ${l.name}: ${fmt(l.qty)} ${l.uom}`).join('\n');
  return `🧾 *Order ${order.code}* from ${cfg.collegeName}\n${lines}${order.note && !/^Auto-drafted/.test(order.note) ? `\nNote: ${order.note}` : ''}\n\nPlease reply *YES* to confirm delivery today, or tell us what is not available.`;
}

async function approveAndSend(orderId, userId) {
  const order = await SupplierOrder.findById(orderId).populate('vendor');
  if (!order) throw new HttpError(404, 'Order not found');
  if (order.status !== 'pending_approval') throw new HttpError(409, `Order is already ${order.status}`);
  if (!order.vendor?.phone) throw new HttpError(400, `Add a WhatsApp number for ${order.vendor?.name || 'the supplier'} in Master Data > Vendors first`);
  const r = await sendText(order.vendor.phone, orderMessage(order));
  if (!r.ok) throw new HttpError(502, `WhatsApp send failed: ${r.error || 'unknown error'}. Order left pending.`);
  order.status = 'sent'; order.approvedBy = userId; order.sentAt = new Date();
  await order.save();
  return order;
}

async function confirmOrder(orderId) {
  const order = await SupplierOrder.findOneAndUpdate({ _id: orderId, status: 'sent' }, { $set: { status: 'confirmed', confirmedAt: new Date() } }, { new: true });
  if (!order) throw new HttpError(409, 'Only sent orders can be confirmed');
  return order;
}

async function cancelOrder(orderId) {
  const order = await SupplierOrder.findOneAndUpdate({ _id: orderId, status: { $in: ['pending_approval', 'sent', 'confirmed'] } }, { $set: { status: 'cancelled' } }, { new: true });
  if (!order) throw new HttpError(409, 'Order cannot be cancelled in its current state');
  return order;
}

/** Goods arrived: add to stock and record purchases. receipts = [{ item, qtyReceived, unitPrice? }] (defaults to full qty). */
async function receiveOrder(orderId, receipts, userId) {
  const order = await SupplierOrder.findById(orderId).populate('vendor');
  if (!order) throw new HttpError(404, 'Order not found');
  if (!['sent', 'confirmed'].includes(order.status)) throw new HttpError(409, `Order is ${order.status}`);
  const given = new Map((receipts || []).map((r) => [String(r.item), r]));
  for (const line of order.lines) {
    const r = given.get(String(line.item));
    const qty = r ? Number(r.qtyReceived) : line.qty - (line.qtyReceived || 0);
    if (!Number.isFinite(qty) || qty < 0) throw new HttpError(400, `Invalid received quantity for ${line.name}`);
    if (qty === 0) continue;
    const price = r && Number(r.unitPrice) >= 0 && r.unitPrice !== undefined ? Number(r.unitPrice) : line.unitPrice;
    await MessItem.updateOne({ _id: line.item }, { $inc: { quantity: qty }, ...(price > 0 ? { $set: { costPerUnit: price } } : {}) });
    await MessPurchase.create({ item: line.item, uom: line.uom, quantityPurchased: qty, unitPrice: price || 0, company: order.vendor?.name, particulars: `Order ${order.code}`, recordedBy: userId });
    line.qtyReceived = (line.qtyReceived || 0) + qty;
  }
  order.status = order.lines.every((l) => l.qtyReceived >= l.qty - 1e-9) ? 'received' : 'confirmed';
  if (order.status === 'received') order.receivedAt = new Date();
  await order.save();
  return order;
}

module.exports = { createOrder, draftOrdersFromForecast, approveAndSend, confirmOrder, cancelOrder, receiveOrder, orderMessage };
