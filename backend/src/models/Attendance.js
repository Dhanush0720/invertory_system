const mongoose = require('mongoose');
const attendanceSchema = new mongoose.Schema({
  staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
  date: { type: String, required: true }, // YYYY-MM-DD local
  status: { type: String, enum: ['present', 'late', 'absent', 'leave', 'off'], required: true },
  checkInAt: { type: Date },
  source: { type: String, enum: ['whatsapp', 'manual', 'system'], default: 'manual' },
  note: { type: String, trim: true }
}, { timestamps: true });
attendanceSchema.index({ staff: 1, date: 1 }, { unique: true });
attendanceSchema.index({ date: 1 });
module.exports = mongoose.model('Attendance', attendanceSchema);
