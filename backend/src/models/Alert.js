const mongoose = require('mongoose');

const alertSchema = new mongoose.Schema({
  severity: { type: String, required: true },   // 'High' | 'Medium' | 'Low'
  issue_type: { type: String, required: true }, // 'Stockout', 'Low Stock', 'No-show', ...
  message: { type: String, required: true },
  recommended_action: { type: String, required: true },
  action_code: { type: String, required: true },
  item: { type: mongoose.Schema.Types.ObjectId, ref: 'Item' },
  messItem: { type: mongoose.Schema.Types.ObjectId, ref: 'MessItem' },
  source: { type: String, enum: ['item', 'mess', 'staff', 'order', 'system'], default: 'system' },
  dedupeKey: { type: String },                  // one active alert per key; prevents repeats
  urgent: { type: Boolean, default: false },
  status: { type: String, default: 'active' },  // 'active' | 'resolved'
  resolvedAt: { type: Date }
}, { timestamps: true });

alertSchema.index({ dedupeKey: 1, status: 1 });
module.exports = mongoose.model('Alert', alertSchema);
