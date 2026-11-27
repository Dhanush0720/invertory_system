const mongoose = require('mongoose');

const messItemSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  nameTelugu: { type: String, trim: true },
  aliases: { type: [String], default: [] }, // extra spellings staff use ("tomatoes", "dal")
  category: {
    type: String,
    enum: ['GROCERY', 'VEGETABLE', 'DAIRY', 'MEAT', 'SPICE', 'FRUIT', 'OTHER'],
    required: true
  },
  quantity: { type: Number, required: true, default: 0 },
  uom: { type: String, enum: ['Kg', 'Litre', 'Pack', 'Bag', 'Nos'], required: true },
  unitWeightKg: { type: Number, min: 0 }, // for Pack/Bag/Nos items: kg per unit, so menu grams can convert
  threshold: { type: Number, default: 5 },
  thresholdMode: { type: String, enum: ['auto', 'manual'], default: 'auto' }, // auto = avg daily use x leadTimeDays
  leadTimeDays: { type: Number, default: 2, min: 0 },
  costPerUnit: { type: Number, default: 0 },
  vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' }
}, { timestamps: true });

messItemSchema.index({ name: 1 });
module.exports = mongoose.model('MessItem', messItemSchema);
