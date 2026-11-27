const cfg = require('../config');
const Staff = require('../models/Staff');
const Attendance = require('../models/Attendance');
const LeaveRequest = require('../models/LeaveRequest');
const MessConsumption = require('../models/MessConsumption');
const SupplierOrder = require('../models/SupplierOrder');
const InboxMessage = require('../models/InboxMessage');
const Alert = require('../models/Alert');
const { todayStr, addDays, dayRange } = require('./time');
const { rosterFor } = require('./attendance');
const { notifyManager } = require('./whatsapp');

const round2 = (n) => Math.round(n * 100) / 100;

async function usageOn(date) {
  const { start, end } = dayRange(date);
  const rows = await MessConsumption.aggregate([
    { $match: { date: { $gte: start, $lt: end } } }, { $unwind: '$itemsUsed' },
    { $group: { _id: '$itemsUsed.item', qty: { $sum: '$itemsUsed.qtyUsed' } } },
    { $lookup: { from: 'messitems', localField: '_id', foreignField: '_id', as: 'it' } }, { $unwind: '$it' },
    { $project: { name: '$it.name', uom: '$it.uom', qty: 1 } }, { $sort: { qty: -1 } }, { $limit: 8 }
  ]);
  return rows.map((r) => ({ name: r.name, uom: r.uom, qty: round2(r.qty) }));
}

async function buildDigestData(date = todayStr()) {
  const yesterday = addDays(date, -1);
  const since = new Date(Date.now() - 24 * 3600000);
  const [rosterToday, yRecords, usage, alerts, orders, leaves, inbox] = await Promise.all([
    rosterFor(date),
    Attendance.find({ date: yesterday }).populate('staff', 'name role'),
    usageOn(yesterday),
    Alert.find({ status: 'active', source: { $in: ['mess', 'item'] } }).sort({ severity: 1, createdAt: -1 }).limit(10),
    SupplierOrder.find({ status: { $in: ['pending_approval', 'sent', 'confirmed'] } }).populate('vendor', 'name'),
    LeaveRequest.find({ status: 'pending' }).populate('staff', 'name role'),
    InboxMessage.find({ handled: false, createdAt: { $gte: since } }).sort({ createdAt: -1 }).limit(10)
  ]);
  const count = (arr, s) => arr.filter((r) => r.status === s);
  return {
    date,
    attendanceYesterday: { present: count(yRecords, 'present').length, late: count(yRecords, 'late').length, absent: count(yRecords, 'absent').map((r) => r.staff?.name).filter(Boolean), leave: count(yRecords, 'leave').length },
    rosterToday: { off: rosterToday.filter((r) => r.status === 'off').map((r) => r.staff.name), onLeave: rosterToday.filter((r) => r.status === 'leave').map((r) => r.staff.name), expected: rosterToday.filter((r) => r.status === 'pending').length },
    usageYesterday: usage,
    stockAlerts: alerts.map((a) => ({ severity: a.severity, message: a.message })),
    orders: { pendingApproval: orders.filter((o) => o.status === 'pending_approval').map((o) => ({ code: o.code, vendor: o.vendor?.name })), awaitingConfirmation: orders.filter((o) => o.status === 'sent').map((o) => ({ code: o.code, vendor: o.vendor?.name })), awaitingDelivery: orders.filter((o) => o.status === 'confirmed').map((o) => ({ code: o.code, vendor: o.vendor?.name })) },
    pendingLeaves: leaves.map((l) => ({ id: l._id, name: l.staff?.name, from: l.fromDate, to: l.toDate, reason: l.reason })),
    inbox: inbox.map((m) => ({ id: m._id, from: m.fromName || m.fromPhone || 'System', body: m.body, urgent: m.urgent, at: m.createdAt }))
  };
}

function digestText(d) {
  const L = [`☀️ *Daily summary: ${d.date}*`, `_${cfg.collegeName}_`, ''];
  const a = d.attendanceYesterday;
  L.push('*Staff (yesterday)*', `Present ${a.present}, late ${a.late}, on leave ${a.leave}${a.absent.length ? `, ❌ absent: ${a.absent.join(', ')}` : ''}`);
  if (d.rosterToday.onLeave.length || d.rosterToday.off.length) L.push(`Today: ${d.rosterToday.onLeave.length ? `on leave: ${d.rosterToday.onLeave.join(', ')}. ` : ''}${d.rosterToday.off.length ? `weekly off: ${d.rosterToday.off.join(', ')}.` : ''}`);
  if (d.pendingLeaves.length) L.push(`📝 ${d.pendingLeaves.length} leave request(s) waiting for you`);
  L.push('', '*Kitchen usage (yesterday)*', d.usageYesterday.length ? d.usageYesterday.map((u) => `• ${u.name} ${u.qty} ${u.uom}`).join('\n') : 'No usage logged');
  L.push('', '*Stock alerts*', d.stockAlerts.length ? d.stockAlerts.map((s) => `${s.severity === 'High' ? '🔴' : '🟠'} ${s.message}`).join('\n') : '✅ Nothing running low');
  const o = d.orders;
  if (o.pendingApproval.length || o.awaitingConfirmation.length || o.awaitingDelivery.length) {
    L.push('', '*Orders*');
    if (o.pendingApproval.length) L.push(`🕒 Waiting for your approval: ${o.pendingApproval.map((x) => `${x.code} (${x.vendor || '?'})`).join(', ')}\nReply *APPROVE <code>* to send.`);
    if (o.awaitingConfirmation.length) L.push(`📤 Sent, no reply yet: ${o.awaitingConfirmation.map((x) => `${x.code} (${x.vendor || '?'})`).join(', ')}`);
    if (o.awaitingDelivery.length) L.push(`🚚 Confirmed, awaiting delivery: ${o.awaitingDelivery.map((x) => `${x.code} (${x.vendor || '?'})`).join(', ')}`);
  }
  if (d.inbox.length) L.push('', `*Messages while you were away (${d.inbox.length})*`, ...d.inbox.slice(0, 6).map((m) => `• ${m.from}: ${m.body.slice(0, 90)}`));
  return L.join('\n');
}

async function sendDigest() {
  const data = await buildDigestData();
  return notifyManager(digestText(data), { urgent: true }); // the digest is the one scheduled message, always delivered
}

module.exports = { buildDigestData, digestText, sendDigest };
