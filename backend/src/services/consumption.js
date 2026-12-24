// The single place where mess stock goes down. Used by the web app AND the WhatsApp bot.
const mongoose = require('mongoose');
const MessItem = require('../models/MessItem');
const MessConsumption = require('../models/MessConsumption');
const HttpError = require('./httpError');

const MEALS = ['BREAKFAST', 'LUNCH', 'SNACKS', 'DINNER', 'GENERAL'];
const round3 = (n) => Math.round(n * 1000) / 1000;

function cleanLines(lines, qtyKey, label) {
  const out = new Map();
  for (const l of lines || []) {
    const id = String(l?.item || '');
    const qty = Number(l?.[qtyKey]);
    if (!mongoose.isValidObjectId(id)) throw new HttpError(400, `${label}: invalid item id`);
    if (!Number.isFinite(qty) || qty <= 0) throw new HttpError(400, `${label}: quantity must be greater than 0`);
    out.set(id, round3((out.get(id) || 0) + qty));
  }
  return out;
}

/**
 * Atomically deducts stock and records the log. All-or-nothing:
 * every deduction is guarded by `quantity >= qty` in the same DB operation (no check-then-write race),
 * and anything already deducted is put back if a later step fails.
 */
async function applyConsumption({ mealType = 'GENERAL', itemsUsed = [], spoilage = [], date, issuedBy, issuedTo, purposeOfUsed, particulars, recordedBy, source = 'app', clientKey }) {
  const alreadyLogged = () => (clientKey ? MessConsumption.findOne({ clientKey }) : null);
  const earlier = await alreadyLogged();
  if (earlier) return earlier; // the phone re-sent an entry we already have
  if (!MEALS.includes(mealType)) throw new HttpError(400, `mealType must be one of ${MEALS.join(', ')}`);
  const used = cleanLines(itemsUsed, 'qtyUsed', 'Usage');
  const spoiled = cleanLines(spoilage, 'qtySpoiled', 'Spoilage');
  if (!used.size && !spoiled.size) throw new HttpError(400, 'Nothing to log: add at least one ingredient');

  const totals = new Map();
  for (const m of [used, spoiled]) for (const [id, q] of m) totals.set(id, round3((totals.get(id) || 0) + q));

  const applied = [];
  try {
    for (const [id, qty] of totals) {
      const updated = await MessItem.findOneAndUpdate({ _id: id, quantity: { $gte: qty } }, { $inc: { quantity: -qty } }, { returnDocument: 'after' });
      if (!updated) {
        const cur = await MessItem.findById(id).select('name quantity uom');
        if (!cur) throw new HttpError(404, 'Ingredient not found');
        throw new HttpError(400, `Insufficient stock for ${cur.name}. Available: ${cur.quantity} ${cur.uom}, requested: ${qty} ${cur.uom}`);
      }
      applied.push([id, qty]);
    }
    const spoilReasons = (spoilage || []).reduce((a, s) => ({ ...a, [String(s.item)]: s.reason }), {});
    const log = await MessConsumption.create({
      date: date || new Date(), mealType, source, issuedBy, issuedTo, purposeOfUsed, particulars, recordedBy, clientKey,
      itemsUsed: [...used].map(([item, qtyUsed]) => ({ item, qtyUsed })),
      spoilage: [...spoiled].map(([item, qtySpoiled]) => ({ item, qtySpoiled, reason: spoilReasons[item] }))
    });
    // Fire-and-forget: raise/refresh low-stock alerts for the items we just touched.
    require('./alertEngine').evaluateMessItems([...totals.keys()]).catch((e) => console.error('alert eval failed:', e.message));
    return log;
  } catch (err) {
    for (const [id, qty] of applied) await MessItem.updateOne({ _id: id }, { $inc: { quantity: qty } }).catch(() => {});
    const twin = await alreadyLogged(); // two copies arrived at the same moment: the other one won
    if (twin) return twin;
    throw err;
  }
}

module.exports = { applyConsumption, MEALS };
