const express = require('express');
const router = express.Router();
const Item = require('../models/Item');
const Distribution = require('../models/Distribution');
const AuditLog = require('../models/AuditLog');
const { protect, authorize } = require('../middleware/auth');
const { escapeRegex, sanitizeItemPayload, parseExcelDate, sanitizeText } = require('../utils/validation');
const { invalidateStatsCache } = require('./dashboard');

// ── Helper: batch aggregation for all items (replaces N+1 per-item queries)
async function buildDistMap(itemIds) {
  const filter = itemIds ? { item: { $in: itemIds } } : {};
  const result = await Distribution.aggregate([
    { $match: filter },
    { $group: { _id: '$item', total: { $sum: '$quantityDistributed' } } }
  ]);
  const map = {};
  result.forEach(r => { map[r._id.toString()] = r.total; });
  return map;
}

// GET /api/items  (supports ?page=1&limit=50&segment=&search=)
router.get('/', protect, async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const segment = sanitizeText(req.query.segment, { max: 80 });
    const search = sanitizeText(req.query.search, { max: 100 });
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(200, parseInt(req.query.limit) || 50);
    const skip = (page - 1) * limit;

    let query = {};
    if (segment) query.segment = segment;

    if (startDate || endDate) {
      query.dateOfPurchase = {};
      if (startDate) {
        const sDate = new Date(startDate);
        sDate.setHours(0, 0, 0, 0);
        query.dateOfPurchase.$gte = sDate;
      }
      if (endDate) {
        const eDate = new Date(endDate);
        eDate.setHours(23, 59, 59, 999);
        query.dateOfPurchase.$lte = eDate;
      }
    }
    if (search) {
      const safeSearch = escapeRegex(search);
      query.$or = [
        { itemName: { $regex: safeSearch, $options: 'i' } },
        { company: { $regex: safeSearch, $options: 'i' } },
        { shopName: { $regex: safeSearch, $options: 'i' } },
        { particulars: { $regex: safeSearch, $options: 'i' } },
        { billNo: { $regex: safeSearch, $options: 'i' } },
      ];

      // Check if the query is a valid date or matching date format
      let parsedDate = null;
      const dmvRegex = /^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/;
      const match = safeSearch.match(dmvRegex);
      if (match) {
        const day = parseInt(match[1]);
        const month = parseInt(match[2]) - 1;
        const year = parseInt(match[3]);
        const d = new Date(year, month, day);
        if (!isNaN(d.getTime())) {
          parsedDate = d;
        }
      } else {
        const d = new Date(search);
        if (!isNaN(d.getTime()) && d.getTime() > 0) {
          parsedDate = d;
        }
      }

      if (parsedDate) {
        const startOfDay = new Date(parsedDate);
        startOfDay.setHours(0, 0, 0, 0);
        const endOfDay = new Date(parsedDate);
        endOfDay.setHours(23, 59, 59, 999);
        query.$or.push({
          dateOfPurchase: {
            $gte: startOfDay,
            $lte: endOfDay
          }
        });
      }
    }

    const [items, total] = await Promise.all([
      Item.find(query).populate('addedBy', 'name').sort('-createdAt').skip(skip).limit(limit),
      Item.countDocuments(query)
    ]);

    const itemsWithStock = items.map(item => {
      const remaining = item.quantityRemaining !== undefined ? item.quantityRemaining : item.quantityPurchased;
      const distributed = item.quantityPurchased - remaining;
      return {
        ...item.toObject(),
        quantityDistributed: distributed,
        quantityRemaining: remaining,
        isLowStock: remaining <= (item.lowStockThreshold || 5) && remaining > 0,
        isOutOfStock: remaining <= 0
      };
    });

    res.json({
      items: itemsWithStock,
      total,
      page,
      pages: Math.ceil(total / limit),
      limit
    });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

// GET /api/items/autocomplete
router.get('/autocomplete', protect, async (req, res) => {
  try {
    const q = sanitizeText(req.query.q, { max: 100 });
    if (!q) return res.json([]);
    const results = await Item.find({ itemName: { $regex: escapeRegex(q), $options: 'i' } })
      .select('itemName segment company uom')
      .limit(10)
      .lean();
    
    const unique = [];
    const seen = new Set();
    for (const item of results) {
      if (!seen.has(item.itemName.toLowerCase())) {
        seen.add(item.itemName.toLowerCase());
        unique.push(item);
      }
    }
    
    res.json(unique);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/items/:id
router.get('/:id', protect, async (req, res) => {
  try {
    const item = await Item.findById(req.params.id).populate('addedBy', 'name');
    if (!item) return res.status(404).json({ message: 'Item not found' });
    const remaining = item.quantityRemaining !== undefined ? item.quantityRemaining : item.quantityPurchased;
    const distributed = item.quantityPurchased - remaining;
    res.json({ 
      ...item.toObject(), 
      quantityDistributed: distributed, 
      quantityRemaining: remaining 
    });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

// POST /api/items
router.post('/', protect, authorize('admin', 'staff'), async (req, res) => {
  try {
    const { payload, error } = sanitizeItemPayload(req.body);
    if (error) return res.status(400).json({ message: error });
    const item = await Item.create({ ...payload, addedBy: req.user._id });
    await AuditLog.create({
      item: item._id,
      performedBy: req.user._id,
      actionType: 'CREATED',
      notes: `Item ${item.itemName} created`
    });
    invalidateStatsCache();
    res.status(201).json(item);
  } catch (err) { res.status(400).json({ message: err.message }); }
});

// PUT /api/items/:id
router.put('/:id', protect, authorize('admin', 'staff'), async (req, res) => {
  try {
    const { payload, error } = sanitizeItemPayload(req.body);
    if (error) return res.status(400).json({ message: error });

    const existingItem = await Item.findById(req.params.id);
    if (!existingItem) return res.status(404).json({ message: 'Item not found' });

    const qtyChanged = existingItem.quantityPurchased !== payload.quantityPurchased;
    if (qtyChanged) {
      const varianceReason = req.body.varianceReason;
      if (!varianceReason || typeof varianceReason !== 'string' || !varianceReason.trim()) {
        return res.status(400).json({ message: 'Variance reason is mandatory when adjusting stock quantity.' });
      }
      const diff = payload.quantityPurchased - existingItem.quantityPurchased;
      payload.quantityRemaining = (existingItem.quantityRemaining !== undefined ? existingItem.quantityRemaining : existingItem.quantityPurchased) + diff;
    }

    const item = await Item.findByIdAndUpdate(req.params.id, payload, { new: true, runValidators: true });
    await AuditLog.create({
      item: item._id,
      performedBy: req.user._id,
      actionType: 'UPDATED',
      notes: qtyChanged 
        ? `Item updated. Qty adjusted: ${existingItem.quantityPurchased} -> ${item.quantityPurchased}. Reason: ${req.body.varianceReason}`
        : `Item ${item.itemName} updated`
    });
    invalidateStatsCache();
    res.json(item);
  } catch (err) { res.status(400).json({ message: err.message }); }
});

// DELETE /api/items/:id
router.delete('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    const varianceReason = req.body.varianceReason || req.query.varianceReason;
    if (!varianceReason || typeof varianceReason !== 'string' || !varianceReason.trim()) {
      return res.status(400).json({ message: 'Reason for deletion is mandatory.' });
    }

    const item = await Item.findByIdAndDelete(req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found' });
    await Distribution.deleteMany({ item: req.params.id });
    await AuditLog.create({
      item: item._id,
      performedBy: req.user._id,
      actionType: 'DELETED',
      notes: `Item ${item.itemName} deleted. Reason: ${varianceReason}`
    });
    invalidateStatsCache();
    res.json({ message: 'Item deleted' });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

// POST /api/items/bulk-delete
router.post('/bulk-delete', protect, authorize('admin'), async (req, res) => {
  try {
    const { ids, reason } = req.body;
    if (!Array.isArray(ids) || !ids.length) {
      return res.status(400).json({ message: 'No item IDs provided for bulk deletion.' });
    }
    const varianceReason = reason || 'Bulk deletion by admin';

    const itemsToDelete = await Item.find({ _id: { $in: ids } });
    if (!itemsToDelete.length) {
      return res.status(404).json({ message: 'No matching items found to delete.' });
    }

    await Item.deleteMany({ _id: { $in: ids } });
    await Distribution.deleteMany({ item: { $in: ids } });

    const auditLogs = itemsToDelete.map(item => ({
      item: item._id,
      performedBy: req.user._id,
      actionType: 'DELETED',
      notes: `Item ${item.itemName} deleted in bulk. Reason: ${varianceReason}`
    }));
    await AuditLog.insertMany(auditLogs, { ordered: false });
    invalidateStatsCache();

    res.json({ success: true, count: itemsToDelete.length, message: `Successfully deleted ${itemsToDelete.length} items.` });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/items/bulk-distribute
router.post('/bulk-distribute', protect, authorize('admin', 'staff'), async (req, res) => {
  try {
    const { items, department, authorisedBy, dateOfDistribution, remarks } = req.body;
    if (!Array.isArray(items) || !items.length) {
      return res.status(400).json({ message: 'No items provided for distribution.' });
    }
    if (!department || !department.trim()) {
      return res.status(400).json({ message: 'Target department is required.' });
    }

    const distDate = dateOfDistribution ? new Date(dateOfDistribution) : new Date();
    const distRecords = [];
    const auditLogs = [];

    for (const distItem of items) {
      const { itemId, quantity } = distItem;
      const qty = parseFloat(quantity);
      if (!itemId || !qty || qty <= 0) continue;

      const itemDoc = await Item.findById(itemId);
      if (!itemDoc) continue;

      const currentRemaining = itemDoc.quantityRemaining !== undefined ? itemDoc.quantityRemaining : itemDoc.quantityPurchased;
      if (qty > currentRemaining) {
        return res.status(400).json({ message: `Cannot distribute ${qty} of "${itemDoc.itemName}". Only ${currentRemaining} available in stock.` });
      }

      itemDoc.quantityRemaining = currentRemaining - qty;
      await itemDoc.save();

      distRecords.push({
        item: itemDoc._id,
        quantityDistributed: qty,
        dateOfDistribution: distDate,
        distributedToDepartment: department.trim(),
        authorisedBy: (authorisedBy || req.user.name || 'Admin').trim(),
        remarks: remarks || 'Bulk distributed',
        uom: itemDoc.uom,
        distributedBy: req.user._id
      });

      auditLogs.push({
        item: itemDoc._id,
        performedBy: req.user._id,
        actionType: 'DISTRIBUTED',
        notes: `Bulk distributed ${qty} ${itemDoc.uom || ''} to ${department}.`
      });
    }

    if (distRecords.length > 0) {
      await Distribution.insertMany(distRecords, { ordered: false });
      await AuditLog.insertMany(auditLogs, { ordered: false });
    }
    invalidateStatsCache();

    res.json({ success: true, count: distRecords.length, message: `Successfully distributed ${distRecords.length} items to ${department}.` });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/items/bulk-import  — optimized: batch-prepare then insertMany
router.post('/bulk-import', protect, authorize('admin', 'staff'), async (req, res) => {
  try {
    const { items } = req.body;
    if (!Array.isArray(items) || !items.length)
      return res.status(400).json({ message: 'No items provided' });

    const toInsert = [];
    const toInsertDist = []; // distributions to create after item insertMany
    const failed = [];

    // ── Phase 1: Validate + prepare documents (no DB writes yet)
    items.forEach((row, i) => {
      try {
        const itemName = (row.itemName || '').toString().trim();
        const quantityPurchased = parseFloat(row.quantityPurchased) || 0;
        if (!itemName) throw new Error('Item name required');

        const dateOfPurchase = parseExcelDate(row.dateOfPurchase) || new Date();
        const unitPrice = parseFloat(row.unitPrice) || 0;
        const discount = parseFloat(row.discount) || 0;
        const tax = parseFloat(row.tax) || 0;
        const subtotal = row.subtotal ? parseFloat(row.subtotal) : parseFloat((quantityPurchased * unitPrice).toFixed(2));
        const calculatedTotal = parseFloat((Math.max(0, subtotal - discount) + tax).toFixed(2));
        const totalCost = row.totalCost ? parseFloat(row.totalCost) : calculatedTotal;

        const distQty = parseFloat(row.quantityDistributed) || 0;
        const doc = {
          segment: (row.segment || row.category || 'OTHER').toString().trim(),
          itemName,
          dateOfPurchase,
          company: (row.company || '').toString().trim() || undefined,
          billNo: (row.billNo || '').toString().trim() || undefined,
          uom: (row.uom || 'Nos').toString().trim(),
          quantityPurchased,
          unitPrice,
          subtotal,
          discount,
          tax,
          totalCost,
          shopName: (row.shopName || '').toString().trim() || undefined,
          particulars: (row.particulars || '').toString().trim() || undefined,
          addedBy: req.user._id,
          quantityRemaining: quantityPurchased - (distQty > 0 && distQty <= quantityPurchased ? distQty : 0)
        };
        toInsert.push({ doc, row: i + 1, distQty, rawRow: row, dateOfPurchase });
      } catch (err) {
        failed.push({ row: i + 1, itemName: (row.itemName || '—'), reason: err.message });
      }
    });

    // ── Phase 2: Batch insert all valid items at once
    const inserted = await Item.insertMany(toInsert.map(t => t.doc), { ordered: false });

    // ── Phase 2.5: Batch insert audit logs
    if (inserted.length > 0) {
      const auditLogs = inserted.map(item => ({
        item: item._id,
        performedBy: req.user._id,
        actionType: 'CREATED',
        notes: `Item ${item.itemName} created via bulk import`
      }));
      await AuditLog.insertMany(auditLogs, { ordered: false });
    }

    const succeeded = [];
    // ── Phase 3: Batch-build distributions for rows that had distQty
    inserted.forEach((created, idx) => {
      const { distQty, rawRow, dateOfPurchase, row, doc } = toInsert[idx];
      succeeded.push({ row, itemName: created.itemName });
      if (distQty > 0 && distQty <= doc.quantityPurchased) {
        let distDate = dateOfPurchase;
        if (rawRow.dateOfDistribution) {
          const parsedDistDate = parseExcelDate(rawRow.dateOfDistribution);
          if (parsedDistDate) distDate = parsedDistDate;
        }
        if (distDate && dateOfPurchase) {
          const pStr = new Date(dateOfPurchase).toISOString().split('T')[0];
          const dStr = new Date(distDate).toISOString().split('T')[0];
          if (dStr < pStr) {
            distDate = dateOfPurchase;
          }
        }
        toInsertDist.push({
          item: created._id,
          quantityDistributed: distQty,
          dateOfDistribution: distDate,
          distributedToDepartment: (rawRow.distributedToDepartment || 'General').toString().trim(),
          distributedTo: (rawRow.distributedTo || rawRow.handoverPerson || '').toString().trim() || undefined,
          authorisedBy: (rawRow.authorisedBy || 'Imported').toString().trim(),
          uom: created.uom,
          distributedBy: req.user._id
        });
      }
    });

    if (toInsertDist.length) await Distribution.insertMany(toInsertDist, { ordered: false });
    invalidateStatsCache();

    res.json({ total: items.length, imported: succeeded.length, failed: failed.length, succeeded, errors: failed });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

module.exports = router;
