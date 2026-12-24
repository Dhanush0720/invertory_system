const express = require('express');
const router = express.Router();
const MessItem = require('../models/MessItem');
const MessConsumption = require('../models/MessConsumption');
const MessMenu = require('../models/MessMenu');
const MessPurchase = require('../models/MessPurchase');
const MessServedLog = require('../models/MessServedLog');
const DailyGroceriesSupply = require('../models/DailyGroceriesSupply');
const MessVegetableLog = require('../models/MessVegetableLog');
const { protect, authorize, READ_MESS } = require('../middleware/auth');
const StockAdjustment = require('../models/StockAdjustment');
const HttpError = require('../services/httpError');
const { applyConsumption } = require('../services/consumption');
const { buildForecast } = require('../services/forecast');
const { escapeRegex, isValidObjectId, clientKeyOf } = require('../utils/validation');

// Case-insensitive exact name match. Names come from uploaded spreadsheets, so they must be escaped
// before being used in a regex (otherwise "(a+)+$" freezes the server, or ".*" matches every item).
const exactNameRegex = (name) => new RegExp(`^${escapeRegex(name)}$`, 'i');

const fail = require('../utils/fail');

// Imported numbers must be real and not negative (a negative purchase would quietly remove stock).
const nonNeg = (v) => {
  const n = parseFloat(v) || 0;
  if (n < 0 || !Number.isFinite(n)) throw new HttpError(400, 'Quantities and prices cannot be negative');
  return n;
};
// Row errors we wrote ourselves are shown; anything from the database is kept in the server log.
const rowError = (err) => (['Error', 'ValidationError'].includes(err?.name) ? err.message : (console.error(err), 'Could not save this row'));
const MAX_ROWS = 5000;
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
router.use((req, res, next) => {
  const rows = Array.isArray(req.body) ? req.body : req.body?.items || req.body?.purchases || req.body?.logs;
  return Array.isArray(rows) && rows.length > MAX_ROWS ? res.status(400).json({ message: `Import at most ${MAX_ROWS} rows at a time` }) : next();
});

// Fields staff may edit on a catalog item. Quantity changes go through adjustStock() so they are always recorded.
const ITEM_FIELDS = ['name', 'nameTelugu', 'aliases', 'category', 'uom', 'unitWeightKg', 'costPerUnit', 'vendor', 'leadTimeDays'];
const SERVED_LOG_FIELDS = ['date', 'mealType', 'itemsNames', 'foodLeftOver', 'feedback', 'boysHostel', 'girlsHostel', 'externals', 'trainers', 'guestsFaculty', 'staffWardens', 'others'];

async function adjustStock(item, newQty, reason, kind, userId) {
  const qty = Number(newQty);
  if (!Number.isFinite(qty) || qty < 0) throw new HttpError(400, 'Quantity must be 0 or more');
  if (!reason || typeof reason !== 'string' || !reason.trim()) throw new HttpError(400, 'A reason is mandatory when changing stock quantity.');
  const updated = await MessItem.findOneAndUpdate({ _id: item._id, quantity: item.quantity }, { $set: { quantity: qty } }, { returnDocument: 'after' });
  if (!updated) throw new HttpError(409, 'Stock changed while you were editing. Reload and try again.');
  await StockAdjustment.create({ item: item._id, kind, previousQty: item.quantity, newQty: qty, delta: Math.round((qty - item.quantity) * 1000) / 1000, reason: reason.trim(), by: userId });
  require('../services/alertEngine').evaluateMessItems([item._id]).catch(() => {});
  return updated;
}

function normalizeUOM(uom) {
  if (!uom) return 'Kg';
  const norm = uom.toString().trim().toLowerCase();
  if (norm === 'kg' || norm === 'kgs' || norm === 'kilogram' || norm === 'kilograms') return 'Kg';
  if (norm === 'litre' || norm === 'litres' || norm === 'liter' || norm === 'liters' || norm === 'l') return 'Litre';
  if (norm === 'pack' || norm === 'packet' || norm === 'packets' || norm === 'packs') return 'Pack';
  if (norm === 'bag' || norm === 'bags') return 'Bag';
  if (norm === 'nos' || norm === 'no' || norm === 'number' || norm === 'numbers' || norm === 'pcs' || norm === 'pieces') return 'Nos';
  
  const matched = ['Kg', 'Litre', 'Pack', 'Bag', 'Nos'].find(val => val.toLowerCase() === norm);
  if (matched) return matched;
  return 'Kg';
}

function normalizeCategory(cat) {
  if (!cat) return 'OTHER';
  const norm = cat.toString().trim().toUpperCase();
  const valid = ['GROCERY', 'VEGETABLE', 'DAIRY', 'MEAT', 'SPICE', 'FRUIT', 'OTHER'];
  if (valid.includes(norm)) return norm;
  if (norm === 'FRUITS') return 'FRUIT';
  return 'OTHER';
}

// ── CATALOG ITEMS ROUTES ──

// GET /api/mess/items - Fetch all mess inventory catalog items
router.get('/items', protect, async (req, res) => {
  try {
    // Kitchen staff need names and amounts, not prices or suppliers' phone numbers.
    const items = req.user.role === 'mess_staff'
      ? await MessItem.find().select('-costPerUnit -vendor')
      : await MessItem.find().populate('vendor', 'name phone');
    res.json(items);
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch mess items' });
  }
});

// POST /api/mess/items - Add a new catalog item
router.post('/items', protect, authorize('admin', 'mess'), async (req, res) => {
  try {
    // Only copy known, editable fields. Never pass req.body straight to the database (mass assignment).
    const data = {};
    for (const k of ITEM_FIELDS) if (req.body[k] !== undefined) data[k] = req.body[k];
    if (req.body.quantity !== undefined) {
      const qty = Number(req.body.quantity);
      if (!Number.isFinite(qty) || qty < 0) return res.status(400).json({ message: 'Quantity must be 0 or more' });
      data.quantity = qty;
    }
    if (req.user.role === 'admin' && req.body.threshold !== undefined) {
      const threshold = Number(req.body.threshold);
      if (!Number.isFinite(threshold) || threshold < 0) return res.status(400).json({ message: 'Threshold must be 0 or more' });
      data.threshold = threshold;
    }
    if (['admin', 'mess'].includes(req.user.role) && ['auto', 'manual'].includes(req.body.thresholdMode)) {
      data.thresholdMode = req.body.thresholdMode;
    }
    if (data.vendor !== undefined && data.vendor !== null && data.vendor !== '' && !isValidObjectId(data.vendor)) {
      return res.status(400).json({ message: 'Invalid vendor' });
    }
    if (data.vendor === '') delete data.vendor;
    const newItem = await MessItem.create(data);
    res.status(201).json(newItem);
  } catch (err) { fail(res, err, 'Failed to add mess item'); }
});

// PUT /api/mess/items/:id - Update item details (whitelisted). Quantity changes require a reason and are recorded.
router.put('/items/:id', protect, authorize('admin', 'mess'), async (req, res) => {
  try {
    const existing = await MessItem.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Item not found' });

    const update = {};
    for (const k of ITEM_FIELDS) if (req.body[k] !== undefined) update[k] = req.body[k];
    if (['admin', 'mess'].includes(req.user.role)) {
      if (req.body.threshold !== undefined && Number(req.body.threshold) !== existing.threshold) { update.threshold = Number(req.body.threshold); update.thresholdMode = 'manual'; }
      if (['auto', 'manual'].includes(req.body.thresholdMode)) update.thresholdMode = req.body.thresholdMode;
    }
    let item = existing;
    if (Object.keys(update).length) item = await MessItem.findByIdAndUpdate(req.params.id, { $set: update }, { returnDocument: 'after', runValidators: true });
    if (req.body.quantity !== undefined && Number(req.body.quantity) !== existing.quantity) {
      item = await adjustStock(existing, req.body.quantity, req.body.varianceReason, 'correction', req.user._id);
    }
    res.json(item);
  } catch (err) { fail(res, err, 'Failed to update item'); }
});

// POST /api/mess/items/:id/count - physical stock count: sets the real quantity and records the difference
router.post('/items/:id/count', protect, authorize('admin', 'mess', 'mess_staff'), async (req, res) => {
  try {
    const item = await MessItem.findById(req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found' });
    const updated = await adjustStock(item, req.body.countedQty, req.body.reason || 'Physical count', 'count', req.user._id);
    res.json({ item: updated, previousQty: item.quantity, delta: Math.round((updated.quantity - item.quantity) * 1000) / 1000 });
  } catch (err) { fail(res, err, 'Failed to record count'); }
});

// GET /api/mess/adjustments - history of stock corrections / counts
router.get('/adjustments', protect, authorize('admin', 'mess', 'mess_staff'), async (req, res) => {
  try {
    if (req.query.item && !isValidObjectId(req.query.item)) return res.status(400).json({ message: 'Invalid item id' });
    const q = req.query.item ? { item: req.query.item } : {};
    res.json(await StockAdjustment.find(q).sort('-createdAt').limit(200).populate('item', 'name uom').populate('by', 'name'));
  } catch (err) { fail(res, err); }
});

// DELETE /api/mess/items/:id - Remove catalog item
// GET /api/mess/items/:id/history -> one item's story: month by month how much was bought, used and spoiled
// (last 12 months, India time) plus its most recent entries. Read-only.
const monthOf = (field) => ({ $dateToString: { format: '%Y-%m', date: field, timezone: 'Asia/Kolkata' } });
router.get('/items/:id/history', protect, authorize(...READ_MESS), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid item id');
    const item = await MessItem.findById(req.params.id).lean();
    if (!item) throw new HttpError(404, 'Item not found');
    const oid = item._id;
    const since = new Date(); since.setMonth(since.getMonth() - 11, 1); since.setHours(0, 0, 0, 0);
    const [bought, used, spoiled, purchases, logs] = await Promise.all([
      MessPurchase.aggregate([
        { $match: { item: oid, purchaseDate: { $gte: since } } },
        { $group: { _id: monthOf('$purchaseDate'), qty: { $sum: '$quantityPurchased' },
          spent: { $sum: { $cond: [{ $gt: ['$totalCost', 0] }, '$totalCost', { $multiply: ['$quantityPurchased', { $ifNull: ['$unitPrice', 0] }] }] } } } }
      ]),
      MessConsumption.aggregate([
        { $match: { date: { $gte: since }, 'itemsUsed.item': oid } }, { $unwind: '$itemsUsed' }, { $match: { 'itemsUsed.item': oid } },
        { $group: { _id: monthOf('$date'), qty: { $sum: '$itemsUsed.qtyUsed' } } }
      ]),
      MessConsumption.aggregate([
        { $match: { date: { $gte: since }, 'spoilage.item': oid } }, { $unwind: '$spoilage' }, { $match: { 'spoilage.item': oid } },
        { $group: { _id: monthOf('$date'), qty: { $sum: '$spoilage.qtySpoiled' } } }
      ]),
      MessPurchase.find({ item: oid }).sort({ purchaseDate: -1 }).limit(15).lean(),
      MessConsumption.find({ $or: [{ 'itemsUsed.item': oid }, { 'spoilage.item': oid }] }).sort({ date: -1 }).limit(15).lean()
    ]);
    const months = {};
    const at = (m) => (months[m] = months[m] || { month: m, bought: 0, used: 0, spoiled: 0, spent: 0 });
    bought.forEach((r) => { at(r._id).bought = r.qty; at(r._id).spent = r.spent; });
    used.forEach((r) => { at(r._id).used = r.qty; });
    spoiled.forEach((r) => { at(r._id).spoiled = r.qty; });
    const same = (x) => String(x.item) === String(oid);
    const recent = [
      ...purchases.map((p) => ({ date: p.purchaseDate, kind: 'bought', qty: p.quantityPurchased, note: p.company || p.shopName || p.billNo || '' })),
      ...logs.flatMap((l) => [
        ...(l.itemsUsed || []).filter(same).map((u) => ({ date: l.date, kind: 'used', qty: u.qtyUsed, note: l.mealType || '' })),
        ...(l.spoilage || []).filter(same).map((u) => ({ date: l.date, kind: 'spoiled', qty: u.qtySpoiled, note: u.reason || '' }))
      ])
    ].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 15);
    res.json({ item, months: Object.values(months).sort((a, b) => b.month.localeCompare(a.month)), recent });
  } catch (err) { fail(res, err, 'Failed to load item history'); }
});

router.delete('/items/:id', protect, authorize('admin', 'mess'), async (req, res) => {
  try {
    const varianceReason = req.body.varianceReason || req.query.varianceReason;
    if (!varianceReason || typeof varianceReason !== 'string' || !varianceReason.trim()) {
      return res.status(400).json({ message: 'Reason for deletion is mandatory.' });
    }

    const item = await MessItem.findByIdAndDelete(req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found' });
    res.json({ message: 'Item deleted successfully' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete item' });
  }
});

// ── DAILY CONSUMPTION & WASTAGE ROUTES ──

// POST /api/mess/consumption - Log daily usage and spoilage (atomic, all-or-nothing)
router.post('/consumption', protect, authorize('admin', 'mess', 'mess_staff'), async (req, res) => {
  try {
    const { mealType, itemsUsed = [], spoilage = [], date, issuedBy, issuedTo, purposeOfUsed, particulars, clientId } = req.body;
    const log = await applyConsumption({ mealType, itemsUsed, spoilage, date, issuedBy, issuedTo, purposeOfUsed, particulars, recordedBy: req.user._id, source: 'app', clientKey: clientKeyOf(req.user, clientId) });
    res.status(201).json(log);
  } catch (err) { fail(res, err, 'Failed to log consumption'); }
});

// GET /api/mess/consumption - Get consumption log history
router.get('/consumption', protect, authorize(...READ_MESS), async (req, res) => {
  try {
    const logs = await MessConsumption.find()
      .populate('itemsUsed.item', 'name category uom')
      .populate('spoilage.item', 'name category uom')
      .populate('recordedBy', 'name')
      .sort({ date: -1 })
      .limit(100);
    res.json(logs);
  } catch (err) {
    res.status(500).json({ message: 'Failed to retrieve logs' });
  }
});

// ── WEEKLY MENU CONFIGURATION ROUTES ──

// GET /api/mess/menu - Fetch weekly menu recipes
router.get('/menu', protect, authorize(...READ_MESS), async (req, res) => {
  try {
    const menu = await MessMenu.find().sort({ createdAt: 1 });
    res.json(menu);
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch weekly menu' });
  }
});

// PUT /api/mess/menu/:day - Edit menu for a specific day
router.put('/menu/:day', protect, authorize('admin', 'mess'), async (req, res) => {
  try {
    if (!DAYS.includes(req.params.day)) return res.status(400).json({ message: 'Unknown day' });
    const menuDay = await MessMenu.findOneAndUpdate(
      { dayOfWeek: req.params.day },
      { $set: { meals: req.body.meals } },
      { returnDocument: 'after', upsert: true, runValidators: true }
    );
    res.json(menuDay);
  } catch (err) {
    fail(res, err, 'Failed to save menu configurations');
  }
});

// ── DEMAND FORECAST CALCULATOR ROUTE ──

// GET /api/mess/forecast?students=&days= - Predict demand and what to order (unit-aware, fuzzy-matched, minus stock and open orders)
router.get('/forecast', protect, authorize(...READ_MESS), async (req, res) => {
  try {
    const f = await buildForecast({ students: req.query.students, days: req.query.days });
    res.json(f.results);
  } catch (err) { fail(res, err, 'Failed to build forecast'); }
});

// ── MESS PURCHASES ROUTES ──

// GET /api/mess/purchases - Fetch all mess purchases
router.get('/purchases', protect, authorize(...READ_MESS), async (req, res) => {
  try {
    const purchases = await MessPurchase.find()
      .populate('item', 'name category uom')
      .populate('recordedBy', 'name')
      .sort({ purchaseDate: -1 });
    res.json(purchases);
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch purchases' });
  }
});

// POST /api/mess/purchases - Record a purchase (increments stock)
router.post('/purchases', protect, authorize('admin', 'mess'), async (req, res) => {
  try {
    const { item, purchaseDate, billNo, company, uom, quantityPurchased, unitPrice, shopName, particulars } = req.body;
    
    if (!(Number(quantityPurchased) > 0)) return res.status(400).json({ message: 'Quantity purchased must be greater than 0' });
    if (unitPrice !== undefined && unitPrice !== '' && !(Number(unitPrice) >= 0)) return res.status(400).json({ message: 'Unit price cannot be negative' });
    const messItem = await MessItem.findById(item);
    if (!messItem) return res.status(404).json({ message: 'Item not found in catalog' });

    const newPurchase = new MessPurchase({
      item,
      purchaseDate,
      billNo,
      company,
      uom,
      quantityPurchased: Number(quantityPurchased),
      unitPrice: Number(unitPrice) || 0,
      shopName,
      particulars,
      recordedBy: req.user._id
    });
    await newPurchase.validate(); // a bad date or unit must not leave extra stock behind
    await MessItem.findByIdAndUpdate(item, { $inc: { quantity: Number(quantityPurchased) } });
    await newPurchase.save();

    res.status(201).json(newPurchase);
  } catch (err) {
    fail(res, err, 'Failed to record purchase');
  }
});

// DELETE /api/mess/purchases/:id - Remove a purchase (decrements stock)
router.delete('/purchases/:id', protect, authorize('admin', 'mess'), async (req, res) => {
  try {
    const purchase = await MessPurchase.findById(req.params.id);
    if (!purchase) return res.status(404).json({ message: 'Purchase record not found' });

    // Decrement stock (refuse if it would go negative, i.e. the goods were already used)
    const reverted = await MessItem.findOneAndUpdate({ _id: purchase.item, quantity: { $gte: Number(purchase.quantityPurchased) } }, { $inc: { quantity: -Number(purchase.quantityPurchased) } });
    if (!reverted) return res.status(409).json({ message: 'Cannot delete: part of this purchase has already been used. Record a stock adjustment instead.' });
    await MessPurchase.findByIdAndDelete(req.params.id);

    res.json({ message: 'Purchase deleted and stock reverted' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete purchase' });
  }
});

// ── DAILY SERVED MEALS & ATTENDANCE ROUTES ──

// GET /api/mess/served-logs - Fetch all served meals logs
router.get('/served-logs', protect, authorize(...READ_MESS), async (req, res) => {
  try {
    const logs = await MessServedLog.find()
      .populate('recordedBy', 'name')
      .sort({ date: -1 });
    res.json(logs);
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch served meal logs' });
  }
});

// POST /api/mess/served-logs - Log a served meal
router.post('/served-logs', protect, authorize('admin', 'mess', 'mess_staff'), async (req, res) => {
  try {
    // Whitelist fields; total is always computed by the model, and recordedBy is always the caller.
    const data = { recordedBy: req.user._id };
    for (const k of SERVED_LOG_FIELDS) if (req.body[k] !== undefined) data[k] = req.body[k];
    const newLog = await MessServedLog.create(data);
    res.status(201).json(newLog);
  } catch (err) { fail(res, err, 'Failed to log served meal'); }
});

// DELETE /api/mess/served-logs/:id - Delete a served meal log
router.delete('/served-logs/:id', protect, authorize('admin', 'mess'), async (req, res) => {
  try {
    const log = await MessServedLog.findByIdAndDelete(req.params.id);
    if (!log) return res.status(404).json({ message: 'Served log not found' });
    res.json({ message: 'Served meal log deleted successfully' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete served log' });
  }
});

// ── BULK IMPORTS ──

// Helper to parse date
function parseExcelDate(raw) {
  if (!raw) return new Date();
  if (typeof raw === 'number') {
    return new Date((raw - 25569) * 86400000);
  }
  const d = new Date(raw);
  return isNaN(d.getTime()) ? new Date() : d;
}

// POST /api/mess/bulk-import-items
router.post('/bulk-import-items', protect, authorize('admin', 'mess'), async (req, res) => {
  try {
    const { items } = req.body;
    if (!Array.isArray(items) || !items.length)
      return res.status(400).json({ message: 'No items provided' });

    let imported = 0;
    let failed = 0;
    const errors = [];

    for (let i = 0; i < items.length; i++) {
      const row = items[i];
      try {
        const name = (row.name || '').toString().trim();
        if (!name) throw new Error('Item name is required');

        const category = normalizeCategory(row.category);
        const quantity = nonNeg(row.quantity);
        const uom = normalizeUOM(row.uom);
        const threshold = req.user.role === 'admin' ? (parseFloat(row.threshold) || 5) : 5;
        const costPerUnit = nonNeg(row.costPerUnit);
        const nameTelugu = (row.nameTelugu || '').toString().trim() || undefined;

        // Check if exists
        let itemDoc = await MessItem.findOne({ name: exactNameRegex(name) });
        if (itemDoc) {
          // Merge / update quantity
          itemDoc.quantity += quantity;
          if (nameTelugu) itemDoc.nameTelugu = nameTelugu;
          if (costPerUnit) itemDoc.costPerUnit = costPerUnit;
          if (req.user.role === 'admin' && row.threshold !== undefined) {
            itemDoc.threshold = threshold;
          }
          await itemDoc.save();
        } else {
          // Create new
          await MessItem.create({
            name,
            nameTelugu,
            category,
            quantity,
            uom,
            threshold,
            costPerUnit
          });
        }
        imported++;
      } catch (err) {
        failed++;
        errors.push({ row: i + 1, itemName: row.name || '—', reason: rowError(err) });
      }
    }

    res.json({ imported, failed, errors });
  } catch (err) {
    fail(res, err, 'Bulk import items failed');
  }
});

// POST /api/mess/bulk-import-purchases
router.post('/bulk-import-purchases', protect, authorize('admin', 'mess'), async (req, res) => {
  try {
    const { purchases } = req.body;
    if (!Array.isArray(purchases) || !purchases.length)
      return res.status(400).json({ message: 'No purchases provided' });

    let imported = 0;
    let failed = 0;
    const errors = [];

    for (let i = 0; i < purchases.length; i++) {
      const row = purchases[i];
      try {
        const itemName = (row.itemName || '').toString().trim();
        if (!itemName) throw new Error('Item Name is required');

        const quantityPurchased = nonNeg(row.quantityPurchased);
        const uom = normalizeUOM(row.uom);
        const unitPrice = nonNeg(row.unitPrice);
        const purchaseDate = parseExcelDate(row.purchaseDate);
        const billNo = (row.billNo || '').toString().trim() || undefined;
        const company = (row.company || '').toString().trim() || undefined;
        const shopName = (row.shopName || '').toString().trim() || undefined;
        const particulars = (row.particulars || '').toString().trim() || undefined;

        // Resolve MessItem
        let itemDoc = await MessItem.findOne({ name: exactNameRegex(itemName) });
        if (!itemDoc) {
          // Create a placeholder item in the catalog
          itemDoc = await MessItem.create({
            name: itemName,
            category: 'OTHER',
            quantity: 0,
            uom: uom,
            threshold: 5
          });
        }

        // Increment stock
        itemDoc.quantity += quantityPurchased;
        await itemDoc.save();

        // Create purchase record
        await MessPurchase.create({
          item: itemDoc._id,
          purchaseDate,
          billNo,
          company,
          uom,
          quantityPurchased,
          unitPrice,
          totalCost: quantityPurchased * unitPrice,
          shopName,
          particulars,
          recordedBy: req.user._id
        });

        imported++;
      } catch (err) {
        failed++;
        errors.push({ row: i + 1, itemName: row.itemName || '—', reason: rowError(err) });
      }
    }

    res.json({ imported, failed, errors });
  } catch (err) {
    fail(res, err, 'Bulk import purchases failed');
  }
});

// POST /api/mess/bulk-import-consumption
router.post('/bulk-import-consumption', protect, authorize('admin', 'mess'), async (req, res) => {
  try {
    const { logs } = req.body;
    if (!Array.isArray(logs) || !logs.length)
      return res.status(400).json({ message: 'No logs provided' });

    let imported = 0;
    let failed = 0;
    const errors = [];

    for (let i = 0; i < logs.length; i++) {
      const row = logs[i];
      try {
        const itemName = (row.itemName || '').toString().trim();
        if (!itemName) throw new Error('Item Name is required');

        const qtyUsed = nonNeg(row.qtyUsed);
        const qtySpoiled = nonNeg(row.qtySpoiled);
        const date = parseExcelDate(row.date);
        const mealType = (row.mealType || 'GENERAL').toString().toUpperCase().trim();
        const reason = (row.reason || '').toString().trim() || undefined;
        const issuedBy = (row.issuedBy || '').toString().trim() || undefined;
        const issuedTo = (row.issuedTo || '').toString().trim() || undefined;
        const purposeOfUsed = (row.purposeOfUsed || '').toString().trim() || undefined;
        const particulars = (row.particulars || '').toString().trim() || undefined;

        const uom = normalizeUOM(row.uom);
        // Resolve MessItem
        let itemDoc = await MessItem.findOne({ name: exactNameRegex(itemName) });
        if (!itemDoc) {
          // Create placeholder
          itemDoc = await MessItem.create({
            name: itemName,
            category: 'OTHER',
            quantity: 0,
            uom: uom,
            threshold: 5
          });
        }

        // Deduct stock
        itemDoc.quantity -= (qtyUsed + qtySpoiled);
        await itemDoc.save();

        const itemsUsed = qtyUsed > 0 ? [{ item: itemDoc._id, qtyUsed }] : [];
        const spoilage = qtySpoiled > 0 ? [{ item: itemDoc._id, qtySpoiled, reason }] : [];

        await MessConsumption.create({
          date,
          mealType,
          itemsUsed,
          spoilage,
          issuedBy,
          issuedTo,
          purposeOfUsed,
          particulars,
          recordedBy: req.user._id
        });

        imported++;
      } catch (err) {
        failed++;
        errors.push({ row: i + 1, itemName: row.itemName || '—', reason: rowError(err) });
      }
    }

    res.json({ imported, failed, errors });
  } catch (err) {
    fail(res, err, 'Bulk import consumption failed');
  }
});

// POST /api/mess/bulk-import-served-logs
router.post('/bulk-import-served-logs', protect, authorize('admin', 'mess'), async (req, res) => {
  try {
    const { logs } = req.body;
    if (!Array.isArray(logs) || !logs.length)
      return res.status(400).json({ message: 'No logs provided' });

    let imported = 0;
    let failed = 0;
    const errors = [];

    for (let i = 0; i < logs.length; i++) {
      const row = logs[i];
      try {
        const itemsNames = (row.itemsNames || '').toString().trim();
        if (!itemsNames) throw new Error('Items served names are required');

        const date = parseExcelDate(row.date);
        const mealType = (row.mealType || 'LUNCH').toString().toUpperCase().trim();
        const foodLeftOver = (row.foodLeftOver || '').toString().trim() || undefined;
        const feedback = (row.feedback || '').toString().trim() || undefined;

        const boysHostel = parseInt(row.boysHostel) || 0;
        const girlsHostel = parseInt(row.girlsHostel) || 0;
        const externals = parseInt(row.externals) || 0;
        const trainers = parseInt(row.trainers) || 0;
        const guestsFaculty = parseInt(row.guestsFaculty) || 0;
        const staffWardens = parseInt(row.staffWardens) || 0;
        const others = parseInt(row.others) || 0;

        await MessServedLog.create({
          date,
          mealType,
          itemsNames,
          foodLeftOver,
          feedback,
          boysHostel,
          girlsHostel,
          externals,
          trainers,
          guestsFaculty,
          staffWardens,
          others,
          recordedBy: req.user._id
        });

        imported++;
      } catch (err) {
        failed++;
        errors.push({ row: i + 1, itemName: row.itemsNames || '—', reason: rowError(err) });
      }
    }

    res.json({ imported, failed, errors });
  } catch (err) {
    fail(res, err, 'Bulk import served logs failed');
  }
});

// ── DAILY GROCERIES SUPPLIES ROUTES ──

// GET /api/mess/groceries-supplies - Fetch all groceries supplies records
router.get('/groceries-supplies', protect, authorize(...READ_MESS), async (req, res) => {
  try {
    const supplies = await DailyGroceriesSupply.find()
      .populate('item', 'name category uom')
      .populate('recordedBy', 'name')
      .sort({ dateIssued: -1 });
    res.json(supplies);
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch daily groceries supplies' });
  }
});

// POST /api/mess/groceries-supplies - Record a grocery supply (decrements stock)
router.post('/groceries-supplies', protect, authorize('admin', 'mess', 'mess_staff'), async (req, res) => {
  try {
    const { item, dateIssued, quantityIssued, purposeOfUsed, purposeOfUsing, issuedTo, issuedBy, particularsExtraCooking } = req.body;
    
    if (!item) return res.status(400).json({ message: 'Item is required' });
    if (!quantityIssued || Number(quantityIssued) <= 0) return res.status(400).json({ message: 'Quantity issued must be greater than 0' });
    if (!issuedTo || !issuedTo.trim()) return res.status(400).json({ message: 'Issued To is required' });
    if (!issuedBy || !issuedBy.trim()) return res.status(400).json({ message: 'Issued By is required' });

    const messItem = await MessItem.findById(item);
    if (!messItem) return res.status(404).json({ message: 'Item not found in catalog' });

    // Atomic decrement: only succeeds if enough stock is still there
    const taken = await MessItem.findOneAndUpdate({ _id: item, quantity: { $gte: Number(quantityIssued) } }, { $inc: { quantity: -Number(quantityIssued) } });
    if (!taken) {
      const cur = await MessItem.findById(item).select('quantity');
      return res.status(400).json({ message: `Insufficient stock for ${messItem.name}! Available: ${cur ? cur.quantity : 0} ${messItem.uom}, Requested: ${quantityIssued} ${messItem.uom}` });
    }

    const newSupply = await DailyGroceriesSupply.create({
      itemName: messItem.name,
      item,
      dateIssued: dateIssued || undefined,
      uom: messItem.uom,
      quantityIssued: Number(quantityIssued),
      purposeOfUsed,
      purposeOfUsing,
      issuedTo,
      issuedBy,
      particularsExtraCooking,
      recordedBy: req.user._id
    });

    res.status(201).json(newSupply);
  } catch (err) {
    fail(res, err, 'Failed to record groceries supply');
  }
});

// DELETE /api/mess/groceries-supplies/:id - Remove a groceries supply (reverts/increments stock)
router.delete('/groceries-supplies/:id', protect, authorize('admin', 'mess'), async (req, res) => {
  try {
    const supply = await DailyGroceriesSupply.findById(req.params.id);
    if (!supply) return res.status(404).json({ message: 'Groceries supply record not found' });

    // Revert/increment stock
    await MessItem.findByIdAndUpdate(supply.item, { $inc: { quantity: Number(supply.quantityIssued) } });
    await DailyGroceriesSupply.findByIdAndDelete(req.params.id);

    res.json({ message: 'Groceries supply record deleted and stock reverted' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete groceries supply record' });
  }
});

// POST /api/mess/groceries-supplies/bulk-import - Bulk import groceries supplies from excel JSON
router.post('/groceries-supplies/bulk-import', protect, authorize('admin', 'mess'), async (req, res) => {
  try {
    const data = req.body;
    if (!Array.isArray(data)) return res.status(400).json({ message: 'Payload must be an array of supply records' });

    let imported = 0;
    let failed = 0;
    const errors = [];

    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      try {
        const itemName = (row.itemName || '').toString().trim();
        if (!itemName) throw new Error('Item Name is required');

        const quantityIssued = !isNaN(Number(row.quantityIssued)) && Number(row.quantityIssued) > 0 ? Number(row.quantityIssued) : 1;
        const issuedTo = (row.issuedTo || 'N/A').toString().trim();
        const issuedBy = (row.issuedBy || 'N/A').toString().trim();
        const dateIssued = row.dateIssued || new Date().toISOString();

        const messItem = await MessItem.findOne({ name: exactNameRegex(itemName) });
        if (!messItem) throw new Error(`Item "${itemName}" not found in catalog`);

        const taken = await MessItem.findOneAndUpdate({ _id: messItem._id, quantity: { $gte: quantityIssued } }, { $inc: { quantity: -quantityIssued } });
        if (!taken) {
          throw new Error(`Insufficient stock: available ${messItem.quantity} ${messItem.uom}, requested ${quantityIssued}`);
        }

        await DailyGroceriesSupply.create({
          itemName: messItem.name,
          item: messItem._id,
          dateIssued,
          uom: messItem.uom,
          quantityIssued,
          purposeOfUsed: row.purposeOfUsed,
          purposeOfUsing: row.purposeOfUsing,
          issuedTo,
          issuedBy,
          particularsExtraCooking: row.particularsExtraCooking,
          recordedBy: req.user._id
        });

        imported++;
      } catch (err) {
        failed++;
        errors.push({ row: i + 1, itemName: row.itemName || '—', reason: rowError(err) });
      }
    }

    res.json({ imported, failed, errors });
  } catch (err) {
    fail(res, err, 'Bulk import groceries supplies failed');
  }
});

// ── VEGETABLES CONSUMPTION & DAMAGE ROUTES ──

// GET /api/mess/vegetable-logs - Fetch all vegetable consumption/damage logs
router.get('/vegetable-logs', protect, authorize(...READ_MESS), async (req, res) => {
  try {
    const logs = await MessVegetableLog.find()
      .populate('item', 'name nameTelugu category uom quantity')
      .populate('recordedBy', 'name')
      .sort({ date: -1 });
    res.json(logs);
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch vegetable logs' });
  }
});

// POST /api/mess/vegetable-logs - Create a vegetable log (decrements stock)
router.post('/vegetable-logs', protect, authorize('admin', 'mess', 'mess_staff'), async (req, res) => {
  try {
    const { item, date, quantityUsed, quantityDamaged, damagedReason, issuedTo, issuedBy, purpose } = req.body;

    if (!item) return res.status(400).json({ message: 'Vegetable item is required' });
    const used = Number(quantityUsed) || 0;
    const damaged = Number(quantityDamaged) || 0;

    if (used < 0 || damaged < 0) {
      return res.status(400).json({ message: 'Quantity used and quantity damaged must be non-negative' });
    }

    const totalToReduce = used + damaged;

    if (totalToReduce <= 0) {
      return res.status(400).json({ message: 'Either quantity used or quantity damaged must be greater than 0' });
    }

    const messItem = await MessItem.findById(item);
    if (!messItem) return res.status(404).json({ message: 'Vegetable item not found in catalog' });

    if (messItem.category !== 'VEGETABLE') {
      return res.status(400).json({ message: 'Item category must be VEGETABLE' });
    }

    // Atomic decrement: only succeeds if enough stock is still there
    const takenVeg = await MessItem.findOneAndUpdate({ _id: item, quantity: { $gte: totalToReduce } }, { $inc: { quantity: -totalToReduce } });
    if (!takenVeg) {
      const cur = await MessItem.findById(item).select('quantity');
      return res.status(400).json({ message: `Insufficient stock for ${messItem.name}! Available: ${cur ? cur.quantity : 0} ${messItem.uom}, Requested: ${totalToReduce} ${messItem.uom}` });
    }

    const newLog = await MessVegetableLog.create({
      item,
      itemName: messItem.name,
      date: date || undefined,
      quantityUsed: used,
      quantityDamaged: damaged,
      uom: messItem.uom,
      damagedReason: damagedReason || undefined,
      issuedTo: issuedTo || undefined,
      issuedBy: issuedBy || undefined,
      purpose: purpose || undefined,
      recordedBy: req.user._id
    });

    res.status(201).json(newLog);
  } catch (err) {
    fail(res, err, 'Failed to record vegetable log');
  }
});

// DELETE /api/mess/vegetable-logs/:id - Delete a vegetable log (reverts stock)
router.delete('/vegetable-logs/:id', protect, authorize('admin', 'mess'), async (req, res) => {
  try {
    const log = await MessVegetableLog.findById(req.params.id);
    if (!log) return res.status(404).json({ message: 'Vegetable log not found' });

    const totalToRevert = (log.quantityUsed || 0) + (log.quantityDamaged || 0);

    // Revert stock
    await MessItem.findByIdAndUpdate(log.item, { $inc: { quantity: totalToRevert } });
    await MessVegetableLog.findByIdAndDelete(req.params.id);

    res.json({ message: 'Vegetable log record deleted and stock reverted' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete vegetable log record' });
  }
});

module.exports = router;
