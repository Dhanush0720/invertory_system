const express = require('express');
const router = express.Router();
const Distribution = require('../models/Distribution');
const Item = require('../models/Item');
const AuditLog = require('../models/AuditLog');
const { protect, authorize } = require('../middleware/auth');
const { escapeRegex, isValidObjectId, parsePositiveNumber, sanitizeDistributionPayload, sanitizeText } = require('../utils/validation');

// GET /api/distributions
router.get('/', protect, async (req, res) => {
  try {
    const { itemId, startDate, endDate } = req.query;
    // Escape user text before it becomes a regex (prevents ReDoS and wildcard tricks).
    const department = sanitizeText(req.query.department, { max: 120 });
    const search = sanitizeText(req.query.search, { max: 100 });
    let query = {};
    if (itemId) {
      if (!isValidObjectId(itemId)) return res.status(400).json({ message: 'Invalid item id' });
      query.item = itemId;
    }
    if (department) query.distributedToDepartment = { $regex: escapeRegex(department), $options: 'i' };

    if (startDate || endDate) {
      query.dateOfDistribution = {};
      if (startDate) query.dateOfDistribution.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        query.dateOfDistribution.$lte = end;
      }
    }

    if (search) {
      const Item = require('../models/Item');
      const items = await Item.find({ itemName: { $regex: escapeRegex(search), $options: 'i' } }).select('_id');
      const itemIds = items.map(i => i._id);
      query.item = { $in: itemIds };
    }

    const distributions = await Distribution.find(query)
      .populate('item', 'itemName category segment uom')
      .populate('distributedBy', 'name')
      .sort('-dateOfDistribution');
    res.json(distributions);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/distributions — admin & staff only
router.post('/', protect, authorize('admin', 'staff'), async (req, res) => {
  try {
    const { payload, error } = sanitizeDistributionPayload(req.body);
    if (error) return res.status(400).json({ message: error });
    const requestedQty = payload.quantityDistributed;

    const item = await Item.findById(payload.item);
    if (!item) return res.status(404).json({ message: 'Item not found' });

    // Validate distribution date is not before purchase date
    if (item.dateOfPurchase && payload.dateOfDistribution) {
      const pDateStr = new Date(item.dateOfPurchase).toISOString().split('T')[0];
      const dDateStr = new Date(payload.dateOfDistribution).toISOString().split('T')[0];
      if (dDateStr < pDateStr) {
        return res.status(400).json({
          message: `Distribution date (${dDateStr}) cannot be earlier than the item's purchase date (${pDateStr}).`
        });
      }
    }

    // Make sure the cached remaining-stock field exists (older/imported items may not have it)
    if (item.quantityRemaining === undefined || item.quantityRemaining === null) {
      const agg = await Distribution.aggregate([
        { $match: { item: item._id } },
        { $group: { _id: null, total: { $sum: '$quantityDistributed' } } }
      ]);
      await Item.updateOne(
        { _id: item._id, quantityRemaining: null },
        { $set: { quantityRemaining: (item.quantityPurchased || 0) - (agg[0]?.total || 0) } }
      );
    }

    // Atomic decrement: succeeds only if enough stock is still available (no check-then-write race)
    const updated = await Item.findOneAndUpdate(
      { _id: item._id, quantityRemaining: { $gte: requestedQty } },
      { $inc: { quantityRemaining: -requestedQty } },
      { new: true }
    );
    if (!updated) {
      const cur = await Item.findById(item._id).select('quantityRemaining');
      return res.status(400).json({ message: `Cannot distribute ${requestedQty}. Only ${cur?.quantityRemaining ?? 0} units available.` });
    }

    let distribution;
    try {
      distribution = await Distribution.create({ ...payload, distributedBy: req.user._id });
    } catch (e) {
      await Item.updateOne({ _id: item._id }, { $inc: { quantityRemaining: requestedQty } }); // put the stock back
      throw e;
    }

    await AuditLog.create({
      item: item._id,
      performedBy: req.user._id,
      actionType: 'DISTRIBUTED',
      notes: `Distributed ${requestedQty} units to ${payload.distributedToDepartment}`
    });

    const newRemaining = updated.quantityRemaining;
    const threshold = item.lowStockThreshold !== undefined ? item.lowStockThreshold : 5;
    if (newRemaining <= threshold) {
      require('../services/alertEngine').runStockCheck().catch((e) => console.error('stock check failed:', e.message));
    }

    const populated = await distribution.populate('item', 'itemName category');
    res.status(201).json(populated);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

router.delete('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    const dist = await Distribution.findById(req.params.id);
    if (!dist) return res.status(404).json({ message: 'Distribution record not found' });

    // Restore cached remaining stock on deletion
    await Item.updateOne({ _id: dist.item, quantityRemaining: { $ne: null } }, { $inc: { quantityRemaining: dist.quantityDistributed } });

    await dist.deleteOne();

    await AuditLog.create({
      item: dist.item,
      performedBy: req.user._id,
      actionType: 'UPDATED',
      notes: `Deleted distribution record for ${dist.quantityDistributed} units (returned to stock)`
    });

    res.json({ message: 'Distribution deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/distributions/:id/return — admin & staff only
router.post('/:id/return', protect, authorize('admin', 'staff'), async (req, res) => {
  try {
    const returnQty = parsePositiveNumber(req.body.quantityReturned);
    if (!returnQty) {
      return res.status(400).json({ message: 'Return quantity must be greater than 0' });
    }

    const dist = await Distribution.findById(req.params.id);
    if (!dist) return res.status(404).json({ message: 'Distribution record not found' });

    if (returnQty > dist.quantityDistributed) {
      return res.status(400).json({ message: `Cannot return ${returnQty}. Only ${dist.quantityDistributed} were distributed.` });
    }

    // Restore cached remaining stock in the Item document
    await Item.updateOne({ _id: dist.item, quantityRemaining: { $ne: null } }, { $inc: { quantityRemaining: returnQty } });

    dist.quantityDistributed -= returnQty;
    dist.remarks = `${dist.remarks ? dist.remarks + ' | ' : ''}Returned ${returnQty} units on ${new Date().toLocaleDateString('en-IN')}`;

    await AuditLog.create({
      item: dist.item,
      performedBy: req.user._id,
      actionType: 'RETURNED',
      notes: `Returned ${returnQty} units to stock from ${dist.distributedToDepartment}`
    });

    // Auto-delete distribution if all items are returned
    if (dist.quantityDistributed === 0) {
      await dist.deleteOne();
      return res.json({ message: 'All items returned. Distribution record removed.' });
    } else {
      await dist.save();
      const populated = await dist.populate('item', 'itemName category');
      res.json(populated);
    }
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
