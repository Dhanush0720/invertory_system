const mongoose = require('mongoose');
const adjSchema = new mongoose.Schema({
  item: { type: mongoose.Schema.Types.ObjectId, ref: 'MessItem', required: true },
  kind: { type: String, enum: ['count', 'correction'], default: 'count' },
  previousQty: { type: Number, required: true },
  newQty: { type: Number, required: true },
  delta: { type: Number, required: true },
  reason: { type: String, required: true, trim: true },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });
adjSchema.index({ item: 1, createdAt: -1 });
module.exports = mongoose.model('StockAdjustment', adjSchema);
