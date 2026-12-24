// Rule-based alerts (no LLM decides what counts as an alert). Deduplicated, auto-resolving.
const cfg = require('../config');
const MessItem = require('../models/MessItem');
const MessConsumption = require('../models/MessConsumption');
const Item = require('../models/Item');
const Distribution = require('../models/Distribution');
const Alert = require('../models/Alert');
const { notifyManager } = require('./whatsapp');

const round2 = (n) => Math.round(n * 100) / 100;

/** Map(itemId -> average units used per operating day), or empty if fewer than 3 days of history. */
async function avgDailyUsage(days = 14) {
  const since = new Date(Date.now() - days * 86400000);
  const operatingDays = (await MessConsumption.distinct('date', { date: { $gte: since } }))
    .map((d) => new Date(d).toISOString().slice(0, 10));
  const n = new Set(operatingDays).size;
  if (n < 3) return new Map();
  const rows = await MessConsumption.aggregate([
    { $match: { date: { $gte: since } } }, { $unwind: '$itemsUsed' },
    { $group: { _id: '$itemsUsed.item', total: { $sum: '$itemsUsed.qtyUsed' } } }
  ]);
  return new Map(rows.map((r) => [String(r._id), r.total / n]));
}

/** Reorder point: manual threshold, or avg daily use x lead time (falls back to the stored threshold). */
function effectiveThreshold(item, avg) {
  if (item.thresholdMode === 'manual' || !avg) return { value: item.threshold ?? 5, basis: item.thresholdMode === 'manual' ? 'manual' : 'default' };
  return { value: round2(avg * (item.leadTimeDays ?? 2)), basis: 'auto' };
}

function classifyMess(item, avg) {
  const qty = item.quantity || 0;
  const thr = effectiveThreshold(item, avg);
  const id = String(item._id);
  if (qty <= 0) {
    return { severity: 'High', issue_type: 'Stockout', dedupeKey: `mess:${id}:out`, messItem: item._id, source: 'mess',
      message: `${item.name} is out of stock.`, recommended_action: 'Order today', action_code: 'REORDER' };
  }
  if (qty <= thr.value) {
    const cover = avg ? qty / avg : null;
    return { severity: cover !== null && cover < 1 ? 'High' : 'Medium', issue_type: 'Low Stock', dedupeKey: `mess:${id}:low`, messItem: item._id, source: 'mess',
      message: `${item.name}: ${round2(qty)} ${item.uom} left${cover !== null ? ` (about ${cover.toFixed(1)} days)` : ''}. Reorder point ${thr.value} ${item.uom}.`,
      recommended_action: 'Add to the next order', action_code: 'REORDER' };
  }
  return null;
}

function classifyCollegeItem(item, remaining) {
  const thr = item.lowStockThreshold ?? 5;
  const id = String(item._id);
  if (remaining <= 0) return { severity: 'High', issue_type: 'Stockout', dedupeKey: `item:${id}:out`, item: item._id, source: 'item', message: `${item.itemName} is out of stock.`, recommended_action: 'Raise a purchase', action_code: 'REORDER' };
  if (remaining <= thr) return { severity: 'Medium', issue_type: 'Low Stock', dedupeKey: `item:${id}:low`, item: item._id, source: 'item', message: `${item.itemName}: ${remaining} left (threshold ${thr}).`, recommended_action: 'Plan a purchase', action_code: 'REORDER' };
  return null;
}

/** Upsert descriptors (one active alert per dedupeKey). Returns the ones that are NEW. */
async function upsertAlerts(descs) {
  const fresh = [];
  for (const d of descs) {
    const r = await Alert.findOneAndUpdate(
      { dedupeKey: d.dedupeKey, status: 'active' },
      { $set: { severity: d.severity, issue_type: d.issue_type, message: d.message, recommended_action: d.recommended_action, action_code: d.action_code, source: d.source, urgent: !!d.urgent, item: d.item, messItem: d.messItem } },
      { upsert: true, returnDocument: 'after', includeResultMetadata: true }
    );
    if (!r.lastErrorObject?.updatedExisting) fresh.push(d);
  }
  return fresh;
}

const resolveWhere = (filter) => Alert.updateMany({ status: 'active', ...filter }, { $set: { status: 'resolved', resolvedAt: new Date() } });

function summarize(fresh) {
  return `📦 *Stock alert*\n${fresh.slice(0, 12).map((d) => `• ${d.severity === 'High' ? '🔴' : '🟠'} ${d.message}`).join('\n')}${fresh.length > 12 ? `\n…and ${fresh.length - 12} more` : ''}`;
}

/** Called right after stock changes, for just those mess items. */
async function evaluateMessItems(ids) {
  const [items, avgMap] = await Promise.all([MessItem.find({ _id: { $in: ids } }), avgDailyUsage()]);
  const descs = [];
  for (const it of items) {
    const d = classifyMess(it, avgMap.get(String(it._id)));
    if (d) descs.push(d);
    else await resolveWhere({ messItem: it._id, source: 'mess' });
  }
  const fresh = await upsertAlerts(descs);
  // stockout supersedes low (and vice versa): resolve the sibling key
  for (const d of descs) await resolveWhere({ messItem: d.messItem, source: 'mess', dedupeKey: { $ne: d.dedupeKey } });
  if (fresh.length) await notifyManager(summarize(fresh));
  return fresh;
}

/** Full sweep (scheduled). Resolves alerts that are no longer true. */
async function runStockCheck() {
  const [messItems, avgMap, items] = await Promise.all([MessItem.find(), avgDailyUsage(), Item.find({ assetType: 'Consumable' })]);
  const dist = await Distribution.aggregate([{ $group: { _id: '$item', total: { $sum: '$quantityDistributed' } } }]);
  const distMap = new Map(dist.map((d) => [String(d._id), d.total]));

  const descs = [];
  for (const it of messItems) { const d = classifyMess(it, avgMap.get(String(it._id))); if (d) descs.push(d); }
  for (const it of items) {
    const remaining = it.quantityRemaining ?? ((it.quantityPurchased || 0) - (distMap.get(String(it._id)) || 0));
    const d = classifyCollegeItem(it, remaining); if (d) descs.push(d);
  }
  const fresh = await upsertAlerts(descs);
  await resolveWhere({ source: { $in: ['mess', 'item'] }, dedupeKey: { $nin: descs.map((d) => d.dedupeKey) } });
  if (fresh.length) await notifyManager(summarize(fresh));
  return { active: descs.length, fresh: fresh.length };
}

module.exports = { avgDailyUsage, effectiveThreshold, classifyMess, classifyCollegeItem, evaluateMessItems, runStockCheck, upsertAlerts, resolveWhere };
