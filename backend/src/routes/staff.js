const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const Staff = require('../models/Staff');
const Attendance = require('../models/Attendance');
const LeaveRequest = require('../models/LeaveRequest');
const HttpError = require('../services/httpError');
const { route } = HttpError;
const { normalizePhone } = require('../services/whatsapp');
const { rosterFor, decideLeave } = require('../services/attendance');
const { todayStr } = require('../services/time');
const { isValidObjectId } = require('../utils/validation');

const MANAGE = ['admin', 'staff', 'mess'];
const READ = [...MANAGE, 'viewer'];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function clean(body, partial = false) {
  const out = {};
  if (!partial || body.name !== undefined) { out.name = String(body.name || '').trim(); if (!out.name) throw new HttpError(400, 'Name is required'); }
  if (!partial || body.phone !== undefined) { out.phone = normalizePhone(body.phone); if (out.phone.length < 11) throw new HttpError(400, 'Enter a valid WhatsApp number'); }
  if (body.role !== undefined) out.role = String(body.role).trim().toLowerCase().replace(/\s+/g, '_').slice(0, 40) || 'other';
  for (const k of ['shiftStart', 'shiftEnd']) if (body[k] !== undefined) { if (!HHMM.test(body[k])) throw new HttpError(400, `${k} must be HH:MM`); out[k] = body[k]; }
  if (body.graceMinutes !== undefined) { const g = Number(body.graceMinutes); if (!(g >= 0 && g <= 240)) throw new HttpError(400, 'Grace minutes must be 0-240'); out.graceMinutes = g; }
  if (body.weeklyOff !== undefined) out.weeklyOff = [...new Set((body.weeklyOff || []).map(Number).filter((d) => d >= 0 && d <= 6))];
  if (body.language !== undefined) out.language = body.language === 'te' ? 'te' : 'en';
  if (body.isActive !== undefined) out.isActive = !!body.isActive;
  if (body.notes !== undefined) out.notes = String(body.notes).slice(0, 300);
  return out;
}

router.get('/', protect, authorize(...READ), route(async (req, res) => {
  res.json(await Staff.find(req.query.all === 'true' ? {} : { isActive: true }).sort('name'));
}));
router.post('/', protect, authorize(...MANAGE), route(async (req, res) => { res.status(201).json(await Staff.create(clean(req.body))); }));
router.put('/:id', protect, authorize(...MANAGE), route(async (req, res) => {
  if (!isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid id');
  const s = await Staff.findByIdAndUpdate(req.params.id, { $set: clean(req.body, true) }, { returnDocument: 'after', runValidators: true });
  if (!s) throw new HttpError(404, 'Staff member not found');
  res.json(s);
}));
router.delete('/:id', protect, authorize('admin', 'mess'), route(async (req, res) => { // soft delete: keeps attendance history
  if (!isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid id');
  const s = await Staff.findByIdAndUpdate(req.params.id, { $set: { isActive: false } }, { returnDocument: 'after' });
  if (!s) throw new HttpError(404, 'Staff member not found');
  res.json({ message: 'Staff member deactivated' });
}));

// GET /api/staff/attendance?date=YYYY-MM-DD
router.get('/attendance', protect, authorize(...READ), route(async (req, res) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : todayStr();
  res.json({ date, roster: await rosterFor(date) });
}));
router.post('/attendance', protect, authorize(...MANAGE), route(async (req, res) => {
  const { staffId, date = todayStr(), status } = req.body;
  const note = req.body.note === undefined ? undefined : String(req.body.note).slice(0, 300);
  if (!isValidObjectId(staffId)) throw new HttpError(400, 'Invalid staff id');
  if (!['present', 'late', 'absent', 'leave', 'off'].includes(status)) throw new HttpError(400, 'Invalid status');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, 'Invalid date');
  const rec = await Attendance.findOneAndUpdate({ staff: staffId, date }, { $set: { status, note, source: 'manual', ...(status === 'present' || status === 'late' ? { checkInAt: new Date() } : {}) } }, { upsert: true, returnDocument: 'after' });
  res.json(rec);
}));

router.get('/leaves', protect, authorize(...READ), route(async (req, res) => {
  const q = ['pending', 'approved', 'rejected'].includes(req.query.status) ? { status: req.query.status } : {};
  res.json(await LeaveRequest.find(q).sort('-createdAt').limit(100).populate('staff', 'name role phone'));
}));
router.post('/leaves/:id/decide', protect, authorize(...MANAGE), route(async (req, res) => {
  if (!isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid id');
  res.json(await decideLeave(req.params.id, req.body.decision, req.user._id));
}));

module.exports = router;
