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
  neededFor: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ }, // delivery day
  requestedBy: { type: String, trim: true }, // kitchen staff name when the list came from them
  requestKey: { type: String }, // one per phone submission + supplier, so a re-sent list is not ordered twice
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  sentAt: Date, confirmedAt: Date, receivedAt: Date
}, { timestamps: true });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ requestKey: 1 }, { unique: true, partialFilterExpression: { requestKey: { $type: 'string' } } });
module.exports = mongoose.model('SupplierOrder', orderSchema);
