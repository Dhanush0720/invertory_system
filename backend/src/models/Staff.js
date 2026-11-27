const mongoose = require('mongoose');
const staffSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, unique: true, trim: true }, // digits only, with country code
  role: { type: String, default: 'other', trim: true },              // cook, helper, storekeeper, ticket_counter...
  shiftStart: { type: String, default: '06:00' },                    // HH:MM local
  shiftEnd: { type: String, default: '14:00' },
  graceMinutes: { type: Number, default: 30, min: 0 },               // no-show alert fires after shiftStart + grace
  weeklyOff: { type: [Number], default: [] },                        // 0=Sun..6=Sat
  language: { type: String, enum: ['en', 'te'], default: 'en' },     // language for WhatsApp replies
  isActive: { type: Boolean, default: true },
  notes: { type: String, trim: true }
}, { timestamps: true });
module.exports = mongoose.model('Staff', staffSchema);
