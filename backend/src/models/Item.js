const mongoose = require('mongoose');

const itemSchema = new mongoose.Schema({
  // === PURCHASE SECTION (matches Excel columns A-K) ===
  segment:          { type: String, default: 'OTHER' },
  itemName:         { type: String, required: true, trim: true },
  dateOfPurchase:   { type: Date },
  company:          { type: String, trim: true },
  billNo:           { type: String, trim: true },
  uom:              { type: String, default: 'Nos' },
  quantityPurchased:{ type: Number, default: 0 },
  unitPrice:        { type: Number, default: 0 },
  subtotal:         { type: Number, default: 0 },
  discount:         { type: Number, default: 0 },
  tax:              { type: Number, default: 0 },
  totalCost:        { type: Number, default: 0 },
  shopName:         { type: String, trim: true },
  particulars:      { type: String, trim: true },
  lowStockThreshold:{ type: Number, default: 5 },
  quantityRemaining:{ type: Number },

  // === ESTATE MANAGER EXTENSIONS ===
  assetType:           { type: String, enum: ['Fixed Asset', 'Consumable'], default: 'Consumable' },
  qrCodeId:            { type: String }, // unique string from QR — index declared below
  location:            { type: mongoose.Schema.Types.ObjectId, ref: 'Location' }, // physical location
  warrantyExpiryDate:  { type: Date },
  nextMaintenanceDate: { type: Date },
  documentUrl:         { type: String }, // link to pdf manual or warranty uploaded via multer


  // === META ===
  addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

// ── Indexes for fast queries
itemSchema.index({ segment: 1 });
itemSchema.index({ dateOfPurchase: -1 });
itemSchema.index({ totalCost: -1 });
itemSchema.index({ createdAt: -1 });
itemSchema.index({ assetType: 1 });
itemSchema.index({ itemName: 'text', company: 'text', shopName: 'text', particulars: 'text' });
itemSchema.index({ qrCodeId: 1 }, { unique: true, sparse: true }); // sparse allows multiple null values

// Auto-calculate totalCost & set initial remaining stock
itemSchema.pre('save', function (next) {
  this.subtotal = parseFloat(((this.quantityPurchased || 0) * (this.unitPrice || 0)).toFixed(2));
  const taxableAmount = Math.max(0, this.subtotal - (this.discount || 0));
  this.totalCost = parseFloat((taxableAmount + (this.tax || 0)).toFixed(2));
  if (this.isNew && this.quantityRemaining === undefined) {
    this.quantityRemaining = this.quantityPurchased;
  }
  next();
});

module.exports = mongoose.model('Item', itemSchema);
