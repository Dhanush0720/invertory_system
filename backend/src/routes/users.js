const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { protect, authorize } = require('../middleware/auth');
const { USER_ROLES, isStrongPassword, isValidObjectId, isValidEmail, normalizeEmail, sanitizeText } = require('../utils/validation');

const fail = require('../utils/fail');
const { normalizePhone } = require('../services/whatsapp');
// WhatsApp number for password-reset codes. '' clears it. Returns { phone } or { error }.
async function phoneFrom(raw, selfId) {
  if (raw === undefined) return {};
  if (raw === null || String(raw).trim() === '') return { phone: null };
  const phone = normalizePhone(raw);
  if (phone.length < 11 || phone.length > 15) return { error: 'Enter a valid WhatsApp number (10 digits, or with country code)' };
  const taken = await User.findOne({ phone, ...(selfId ? { _id: { $ne: selfId } } : {}) }).select('_id');
  if (taken) return { error: 'This WhatsApp number is already used by another account' };
  return { phone };
}
const HIDDEN = '-password -resetPasswordToken -resetPasswordExpire -resetAttempts';

async function ensureActiveAdminRemains(targetUserId) {
  const remainingAdmins = await User.countDocuments({
    role: 'admin',
    isActive: true,
    _id: { $ne: targetUserId }
  });
  return remainingAdmins > 0;
}

router.get('/', protect, authorize('admin'), async (req, res) => {
  try {
    const users = await User.find().select(HIDDEN).sort('-createdAt');
    res.json(users);
  } catch (err) {
    fail(res, err);
  }
});

router.post('/', protect, authorize('admin'), async (req, res) => {
  try {
    const name = sanitizeText(req.body.name, { allowEmpty: false, max: 120 });
    const email = normalizeEmail(req.body.email);
    const password = req.body.password;
    const role = req.body.role;

    if (!name) return res.status(400).json({ message: 'Name is required' });
    if (!isValidEmail(email)) return res.status(400).json({ message: 'A valid email is required' });
    if (!USER_ROLES.includes(role)) return res.status(400).json({ message: 'Invalid role selected' });
    if (!isStrongPassword(password)) {
      return res.status(400).json({ message: 'Password must be at least 10 characters and include upper, lower, number, and symbol' });
    }

    const exists = await User.findOne({ email });
    if (exists) return res.status(400).json({ message: 'Email already in use' });
    const ph = await phoneFrom(req.body.phone);
    if (ph.error) return res.status(400).json({ message: ph.error });

    const hashed = await bcrypt.hash(password, 12);
    const user = await User.create({ name, email, password: hashed, role, ...(ph.phone ? { phone: ph.phone } : {}) });
    res.status(201).json({ id: user._id, name: user.name, email: user.email, role: user.role, phone: user.phone });
  } catch (err) {
    fail(res, err);
  }
});

router.put('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid user id' });
    const existingUser = await User.findById(req.params.id).select('role isActive');
    if (!existingUser) return res.status(404).json({ message: 'User not found' });

    const updates = {};
    if (req.body.name !== undefined) {
      const name = sanitizeText(req.body.name, { allowEmpty: false, max: 120 });
      if (!name) return res.status(400).json({ message: 'Name cannot be empty' });
      updates.name = name;
    }

    if (req.body.role !== undefined) {
      if (!USER_ROLES.includes(req.body.role)) return res.status(400).json({ message: 'Invalid role selected' });
      updates.role = req.body.role;
    }

    if (req.body.isActive !== undefined) {
      if (typeof req.body.isActive !== 'boolean') return res.status(400).json({ message: 'isActive must be true or false' }); // the text "false" would otherwise switch an account ON
      updates.isActive = req.body.isActive;
    }

    const ph = await phoneFrom(req.body.phone, req.params.id);
    if (ph.error) return res.status(400).json({ message: ph.error });
    const unset = {};
    if (ph.phone === null) unset.phone = 1; else if (ph.phone) updates.phone = ph.phone;

    if (req.body.password) {
      if (!isStrongPassword(req.body.password)) {
        return res.status(400).json({ message: 'Password must be at least 10 characters and include upper, lower, number, and symbol' });
      }
      updates.password = await bcrypt.hash(req.body.password, 12);
      updates.passwordChangedAt = new Date(); // signs out that user's existing sessions
    }

    const demotingAdmin = existingUser.role === 'admin' && updates.role && updates.role !== 'admin';
    const deactivatingAdmin = existingUser.role === 'admin' && updates.isActive === false;
    if ((demotingAdmin || deactivatingAdmin) && !(await ensureActiveAdminRemains(req.params.id))) {
      return res.status(400).json({ message: 'At least one active admin account must remain.' });
    }

    if (req.params.id === req.user._id.toString() && updates.isActive === false) {
      return res.status(400).json({ message: 'You cannot deactivate your own account' });
    }

    const user = await User.findByIdAndUpdate(req.params.id, { $set: updates, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { returnDocument: 'after' }).select(HIDDEN);
    res.json(user);
  } catch (err) {
    fail(res, err);
  }
});

router.delete('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid user id' });
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ message: 'Cannot delete your own account' });
    }

    const user = await User.findById(req.params.id).select('role');
    if (!user) return res.status(404).json({ message: 'User not found' });

    if (user.role === 'admin' && !(await ensureActiveAdminRemains(req.params.id))) {
      return res.status(400).json({ message: 'At least one active admin account must remain.' });
    }

    await user.deleteOne();
    res.json({ message: 'User deleted' });
  } catch (err) {
    fail(res, err);
  }
});

module.exports = router;
