const MessItem = require('../models/MessItem');
const MessMenu = require('../models/MessMenu');
const MessServedLog = require('../models/MessServedLog');
const SupplierOrder = require('../models/SupplierOrder');
const cfg = require('../config');
const { matchItem } = require('./matcher');
const { todayStr, addDays, dayName } = require('./time');

const MEAL_KEYS = ['breakfast', 'lunch', 'snacks', 'dinner'];
const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Pure core (unit-tested). Menu quantities are grams per student per meal.
 * dates: ['YYYY-MM-DD', ...] to plan for. onOrder: Map(itemId -> qty already ordered, not yet received).
 */
function computeForecast({ items, menuByDay, headcount, dates, onOrder = new Map() }) {
  const needKg = new Map();
  const unmatched = new Map();
  for (const date of dates) {
    const menu = menuByDay[dayName(date)];
    if (!menu) continue;
    for (const meal of MEAL_KEYS) {
      for (const ing of menu.meals?.[meal]?.ingredients || []) {
        const r = matchItem(ing.itemName, items);
        if (!r || r.ambiguous) {
          const key = String(ing.itemName).toLowerCase();
          unmatched.set(key, { name: ing.itemName, reason: r?.ambiguous ? `could be: ${r.ambiguous.map((i) => i.name).join(' / ')}` : 'no matching item in stock catalog' });
          continue;
        }
        const id = String(r.item._id);
        needKg.set(id, (needKg.get(id) || 0) + (ing.perStudentQtyGrams * (headcount[meal] || 0)) / 1000);
      }
    }
  }
  const byId = new Map(items.map((i) => [String(i._id), i]));
  const results = [];
  for (const [id, kg] of needKg) {
    const item = byId.get(id);
    const stock = item.quantity || 0;
    const incoming = onOrder.get(id) || 0;
    let required = null; let warning;
    if (item.uom === 'Kg' || item.uom === 'Litre') required = kg; // menu grams -> kg, ml treated as g for liquids
    else if (item.unitWeightKg > 0) required = kg / item.unitWeightKg;
    else warning = `Menu needs about ${round2(kg)} kg but this item is counted in ${item.uom}. Set "kg per ${item.uom}" on the item to include it.`;
    let shortage = required === null ? null : Math.max(0, required - stock - incoming);
    if (shortage !== null && item.uom !== 'Kg' && item.uom !== 'Litre') shortage = Math.ceil(shortage - 1e-9);
    results.push({
      itemId: id, name: item.name, category: item.category, uom: item.uom,
      required: required === null ? null : round2(required), currentStock: round2(stock), onOrder: round2(incoming),
      shortage: shortage === null ? null : round2(shortage),
      estimatedCost: shortage !== null && item.costPerUnit > 0 ? round2(shortage * item.costPerUnit) : null,
      vendor: item.vendor ? { id: item.vendor._id, name: item.vendor.name, email: item.vendor.email, phone: item.vendor.phone } : null,
      warning
    });
  }
  results.sort((a, b) => (b.shortage || 0) - (a.shortage || 0));
  return { results, unmatched: [...unmatched.values()] };
}

async function headcountByMeal(students) {
  if (Number(students) > 0) return Object.fromEntries(MEAL_KEYS.map((m) => [m, Number(students)]));
  const since = new Date(Date.now() - 14 * 86400000);
  const rows = await MessServedLog.aggregate([
    { $match: { date: { $gte: since }, total: { $gt: 0 } } },
    { $group: { _id: '$mealType', avg: { $avg: '$total' } } }
  ]);
  const found = Object.fromEntries(rows.map((r) => [r._id.toLowerCase(), Math.round(r.avg)]));
  const fallback = Object.values(found).length ? Math.round(Object.values(found).reduce((a, b) => a + b, 0) / Object.values(found).length) : cfg.defaultHeadcount;
  return Object.fromEntries(MEAL_KEYS.map((m) => [m, found[m] || fallback]));
}

async function incomingByItem() {
  const orders = await SupplierOrder.find({ status: { $in: ['sent', 'confirmed'] } }).select('lines');
  const m = new Map();
  for (const o of orders) for (const l of o.lines) if (l.item) m.set(String(l.item), (m.get(String(l.item)) || 0) + Math.max(0, l.qty - (l.qtyReceived || 0)));
  return m;
}

/** days=1 plans for today only (daily milk/veg order); days=7 plans the week. */
async function buildForecast({ students, days = 7, startDate } = {}) {
  const [items, menus, headcount, onOrder] = await Promise.all([
    MessItem.find().populate('vendor', 'name email phone'), MessMenu.find(), headcountByMeal(students), incomingByItem()
  ]);
  const start = startDate || todayStr();
  const dates = Array.from({ length: Math.min(Math.max(Number(days) || 7, 1), 14) }, (_, i) => addDays(start, i));
  const menuByDay = Object.fromEntries(menus.map((m) => [m.dayOfWeek, m]));
  return { headcount, dates, ...computeForecast({ items, menuByDay, headcount, dates, onOrder }) };
}

module.exports = { computeForecast, buildForecast, headcountByMeal };
