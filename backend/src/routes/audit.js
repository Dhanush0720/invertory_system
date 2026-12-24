const express = require('express');
const router = express.Router();
const AuditLog = require('../models/AuditLog');
const { protect, authorize } = require('../middleware/auth');
const { escapeRegex, sanitizeText } = require('../utils/validation');

// GET /api/audit
// Fetch audit logs with pagination, only accessible to admins
router.get('/', protect, authorize('admin'), async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit) || 50));
    const skip = (page - 1) * limit;

    // Query values are user input: force them to plain strings and escape them before using them as regexes.
    const actionType = sanitizeText(req.query.actionType, { max: 60 });
    const rawSearch = sanitizeText(req.query.search, { max: 100 });
    const search = rawSearch ? escapeRegex(rawSearch) : '';
    let query = {};

    if (actionType) {
      query.actionType = actionType;
    }

    if (search) {
      const Item = require('../models/Item');
      const User = require('../models/User');

      const matchingItems = await Item.find({ itemName: { $regex: search, $options: 'i' } }).select('_id');
      const itemIds = matchingItems.map(i => i._id);

      const matchingUsers = await User.find({ name: { $regex: search, $options: 'i' } }).select('_id');
      const userIds = matchingUsers.map(u => u._id);

      query.$or = [
        { notes: { $regex: search, $options: 'i' } },
        { item: { $in: itemIds } },
        { performedBy: { $in: userIds } }
      ];
    }

    const [logs, total] = await Promise.all([
      AuditLog.find(query)
        .populate('performedBy', 'name email role')
        .populate('item', 'itemName segment company')
        .sort('-createdAt')
        .skip(skip)
        .limit(limit),
      AuditLog.countDocuments(query)
    ]);

    res.json({
      logs,
      total,
      page,
      pages: Math.ceil(total / limit),
      limit
    });
  } catch (err) {
    console.error('audit list failed:', err);
    res.status(500).json({ message: 'Failed to load audit logs' });
  }
});

module.exports = router;
