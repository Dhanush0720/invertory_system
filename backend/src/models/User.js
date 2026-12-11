const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  password: { type: String, required: true },
  role: { type: String, enum: ['admin', 'staff', 'viewer', 'mess', 'mess_staff'], default: 'viewer' },
  isActive: { type: Boolean, default: true },
  phone: { type: String, trim: true, sparse: true, unique: true }, // WhatsApp number (digits with country code): password reset codes go here
  resetPasswordToken: { type: String },   // sha256 of the 6-digit WhatsApp reset code
  resetPasswordExpire: { type: Date },
  resetAttempts: { type: Number, default: 0 },
  passwordChangedAt: { type: Date } // tokens issued before this are rejected
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
