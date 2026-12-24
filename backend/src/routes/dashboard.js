const express = require('express');
const router  = express.Router();
const Item    = require('../models/Item');
const Distribution = require('../models/Distribution');
const Department = require('../models/Department');
const { protect, authorize, READ_INVENTORY } = require('../middleware/auth');
const fail = require('../utils/fail');

// ── Simple in-memory cache (60 seconds TTL) — invalidated on demand
let _statsCache = null;
let _statsCacheExpiry = 0;
const CACHE_TTL_MS = 60_000; // 1 minute

function invalidateStatsCache() { _statsCache = null; _statsCacheExpiry = 0; }

router.get('/stats', protect, authorize(...READ_INVENTORY), async (req, res) => {
  if (_statsCache && Date.now() < _statsCacheExpiry) {
    return res.json(_statsCache);
  }
  try {
    // 1. Run count and summary aggregation queries in parallel
    const [
      totalItems,
      totalPurchasedRes,
      totalDistributedRes,
      totalValueRes,
      outOfStockItems,
      lowStockItems,
      categoryBreakdown,
      topItemsByCost,
      monthlyTrendDesc,
      deptDistStats,
      recentDistributions,
      departments
    ] = await Promise.all([
      // Total count of items
      Item.countDocuments(),

      // Total quantity purchased
      Item.aggregate([
        { $group: { _id: null, total: { $sum: { $ifNull: ["$quantityPurchased", 0] } } } }
      ]),

      // Total quantity distributed
      Distribution.aggregate([
        { $group: { _id: null, total: { $sum: "$quantityDistributed" } } }
      ]),

      // Total value
      Item.aggregate([
        { $group: { _id: null, total: { $sum: { $ifNull: ["$totalCost", 0] } } } }
      ]),

      // Out of stock items (remaining <= 0 and purchased > 0)
      Item.countDocuments({
        quantityPurchased: { $gt: 0 },
        $or: [
          { quantityRemaining: { $lte: 0 } },
          { quantityRemaining: { $exists: false } }
        ]
      }),

      // Low stock items (0 < remaining <= lowStockThreshold or 5)
      Item.countDocuments({
        quantityPurchased: { $gt: 0 },
        quantityRemaining: { $gt: 0 },
        $expr: {
          $lte: [
            "$quantityRemaining",
            { $ifNull: ["$lowStockThreshold", 5] }
          ]
        }
      }),

      // Category breakdown
      Item.aggregate([
        {
          $project: {
            segment: { $ifNull: ["$segment", "OTHER"] },
            quantityPurchased: { $ifNull: ["$quantityPurchased", 0] },
            quantityRemaining: { $ifNull: ["$quantityRemaining", "$quantityPurchased"] },
            totalCost: { $ifNull: ["$totalCost", 0] }
          }
        },
        {
          $project: {
            segment: 1,
            quantityPurchased: 1,
            quantityRemaining: 1,
            totalCost: 1,
            distributed: { $subtract: ["$quantityPurchased", "$quantityRemaining"] }
          }
        },
        {
          $group: {
            _id: "$segment",
            category: { $first: "$segment" },
            purchased: { $sum: "$quantityPurchased" },
            distributed: { $sum: "$distributed" },
            remaining: { $sum: "$quantityRemaining" },
            totalCost: { $sum: "$totalCost" },
            itemCount: { $sum: 1 }
          }
        },
        { $sort: { totalCost: -1 } }
      ]),

      // Top items by cost
      Item.aggregate([
        {
          $group: {
            _id: { segment: { $ifNull: ["$segment", "OTHER"] }, itemName: "$itemName" },
            itemName: { $first: "$itemName" },
            segment: { $first: { $ifNull: ["$segment", "OTHER"] } },
            totalCost: { $sum: { $ifNull: ["$totalCost", 0] } },
            qty: { $sum: { $ifNull: ["$quantityPurchased", 0] } }
          }
        },
        { $match: { totalCost: { $gt: 0 } } },
        { $sort: { totalCost: -1 } },
        { $limit: 25 }
      ]),

      // Monthly purchase trend (last 12 months)
      Item.aggregate([
        { $match: { dateOfPurchase: { $ne: null } } },
        {
          $group: {
            _id: {
              year: { $year: "$dateOfPurchase" },
              month: { $month: "$dateOfPurchase" }
            },
            totalCost: { $sum: { $ifNull: ["$totalCost", 0] } },
            qty: { $sum: { $ifNull: ["$quantityPurchased", 0] } },
            count: { $sum: 1 }
          }
        },
        {
          $project: {
            _id: 0,
            month: {
              $concat: [
                { $toString: "$_id.year" },
                "-",
                {
                  $cond: {
                    if: { $lt: ["$_id.month", 10] },
                    then: { $concat: ["0", { $toString: "$_id.month" }] },
                    else: { $toString: "$_id.month" }
                  }
                }
              ]
            },
            totalCost: 1,
            qty: 1,
            count: 1
          }
        },
        { $sort: { month: -1 } },
        { $limit: 12 }
      ]),

      // Department breakdown distribution stats
      Distribution.aggregate([
        {
          $lookup: {
            from: "items",
            localField: "item",
            foreignField: "_id",
            as: "itemDoc"
          }
        },
        { $unwind: { path: "$itemDoc", preserveNullAndEmptyArrays: true } },
        {
          $group: {
            _id: {
              dept: { $ifNull: ["$distributedToDepartment", "Unknown"] },
              itemName: { $ifNull: ["$itemDoc.itemName", null] }
            },
            qty: { $sum: "$quantityDistributed" },
            cost: { $sum: { $multiply: ["$quantityDistributed", { $ifNull: ["$itemDoc.unitPrice", 0] }] } },
            count: { $sum: 1 }
          }
        },
        {
          $group: {
            _id: "$_id.dept",
            quantityDistributed: { $sum: "$qty" },
            itemsCount: { $sum: "$count" },
            estimatedValue: { $sum: "$cost" },
            topItems: {
              $push: {
                name: "$_id.itemName",
                qty: "$qty",
                cost: "$cost"
              }
            }
          }
        }
      ]),

      // Recent distributions
      Distribution.find()
        .populate('item', 'itemName segment')
        .sort('-createdAt')
        .limit(8)
        .lean(),

      // Departments list for budgets
      Department.find().lean()
    ]);

    // 2. Parse summary totals
    const totalPurchased = totalPurchasedRes[0]?.total || 0;
    const totalDistributed = totalDistributedRes[0]?.total || 0;
    const totalValue = totalValueRes[0]?.total || 0;

    // Reverse monthly trend to sort ascending
    const monthlyTrend = monthlyTrendDesc.reverse();

    // 3. Process department budgets & breakdown
    const deptMap = {};
    departments.forEach(dep => {
      deptMap[dep.name] = {
        department: dep.name,
        quantityDistributed: 0,
        itemsCount: 0,
        estimatedValue: 0,
        budget: dep.budget || 0,
        topItems: []
      };
    });

    deptDistStats.forEach(stat => {
      const deptName = stat._id;
      const topItems = (stat.topItems || [])
        .filter(t => t.name !== null)
        .sort((a, b) => b.qty - a.qty);

      if (deptMap[deptName]) {
        deptMap[deptName].quantityDistributed = stat.quantityDistributed;
        deptMap[deptName].itemsCount = stat.itemsCount;
        deptMap[deptName].estimatedValue = stat.estimatedValue;
        deptMap[deptName].topItems = topItems;
      } else {
        deptMap[deptName] = {
          department: deptName,
          quantityDistributed: stat.quantityDistributed,
          itemsCount: stat.itemsCount,
          estimatedValue: stat.estimatedValue,
          budget: 0,
          topItems: topItems
        };
      }
    });

    const departmentBreakdown = Object.values(deptMap)
      .sort((a, b) => b.quantityDistributed - a.quantityDistributed);

    const payload = {
      totalItems, totalPurchased, totalDistributed,
      totalValue, outOfStockItems, lowStockItems,
      categoryBreakdown, topItemsByCost, monthlyTrend,
      departmentBreakdown,
      recentDistributions
    };

    // Cache the result
    _statsCache = payload;
    _statsCacheExpiry = Date.now() + CACHE_TTL_MS;
    res.json(payload);
  } catch (err) {
    fail(res, err);
  }
});

module.exports = { router, invalidateStatsCache };
