const mongoose = require('mongoose');
const vendorSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true, trim: true },
  phone: { type: String, trim: true },    // WhatsApp-capable number, digits with country code
  email: { type: String, trim: true, lowercase: true },
  category: { type: String, trim: true }  // milk, vegetables, grocery...
}, { timestamps: true });
module.exports = mongoose.model('Vendor', vendorSchema);
