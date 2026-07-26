const mongoose = require('mongoose');

const messVegetableLogSchema = new mongoose.Schema({
  date: { type: Date, default: Date.now },
  item: { type: mongoose.Schema.Types.ObjectId, ref: 'MessItem', required: true },
  itemName: { type: String, required: true, trim: true },
  quantityUsed: { type: Number, required: true, default: 0 },
  quantityDamaged: { type: Number, required: true, default: 0 },
  uom: { type: String, required: true, trim: true },
  damagedReason: { type: String, trim: true },
  issuedTo: { type: String, trim: true },
  issuedBy: { type: String, trim: true },
  purpose: { type: String, trim: true },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

module.exports = mongoose.model('MessVegetableLog', messVegetableLogSchema);
