const mongoose = require('mongoose');
const inboxSchema = new mongoose.Schema({
  fromPhone: { type: String, trim: true },
  fromName: { type: String, trim: true },
  kind: { type: String, enum: ['text', 'voice', 'system'], default: 'text' },
  body: { type: String, required: true },
  urgent: { type: Boolean, default: false },
  afterHours: { type: Boolean, default: false },
  handled: { type: Boolean, default: false }
}, { timestamps: true });
inboxSchema.index({ handled: 1, createdAt: -1 });
module.exports = mongoose.model('InboxMessage', inboxSchema);
