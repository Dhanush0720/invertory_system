const mongoose = require('mongoose');
const lineSchema = new mongoose.Schema({
  item: { type: mongoose.Schema.Types.ObjectId, ref: 'MessItem' },
  name: { type: String, required: true },
  qty: { type: Number, required: true, min: 0.001 },
  uom: { type: String, required: true },
  unitPrice: { type: Number, default: 0, min: 0 },
  qtyReceived: { type: Number, default: 0, min: 0 }
}, { _id: false });
const orderSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true },
  vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' },
  lines: { type: [lineSchema], validate: (v) => v.length > 0 },
  status: { type: String, enum: ['pending_approval', 'sent', 'confirmed', 'received', 'cancelled'], default: 'pending_approval' },
  note: { type: String, trim: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  sentAt: Date, confirmedAt: Date, receivedAt: Date
}, { timestamps: true });
orderSchema.index({ status: 1, createdAt: -1 });
module.exports = mongoose.model('SupplierOrder', orderSchema);
