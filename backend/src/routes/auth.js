const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { protect } = require('../middleware/auth');
const { isValidEmail, normalizeEmail, sanitizeText } = require('../utils/validation');

// Always sign with an explicit algorithm and a bounded lifetime (an unset JWT_EXPIRE must never mean "never expires").
const generateToken = (id) => jwt.sign({ id }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: process.env.JWT_EXPIRE || '8h' });
const isProduction = () => process.env.NODE_ENV === 'production';
// Compared against when the email is unknown, so login takes the same time either way.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 12);
// Same reply whether or not the account exists, so this endpoint cannot be used to discover registered emails.
const RESET_REPLY = { message: 'If this account has a WhatsApp number, a 6-digit code was sent to it. If not, your admin has been asked to reset your password.' };

const REGISTER_REPLY = { message: 'Request sent. An administrator will approve your account. If you already have one, sign in or reset your password.' };

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    // Compare the password exactly as typed (do not trim/collapse spaces, registration hashes it raw).
    const password = typeof req.body.password === 'string' && req.body.password.length <= 200 ? req.body.password : '';
    if (!email || !password || !isValidEmail(email)) {
      return res.status(400).json({ message: 'Please provide valid login credentials' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      await bcrypt.compare(password, DUMMY_HASH); // keep response time the same for unknown emails
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    // Check the password BEFORE revealing account status, so a wrong password never learns anything.
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(401).json({ message: 'Invalid credentials' });

    if (!user.isActive) {
      return res.status(403).json({ message: 'Your account is pending administrator approval. Please contact the administrator.' });
    }

    res.json({
      token: generateToken(user._id),
      user: { id: user._id, name: user.name, email: user.email, role: user.role }
    });
  } catch (err) {
    res.status(500).json({ message: 'Unable to process login right now.' });
  }
});

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const name = sanitizeText(req.body.name, { allowEmpty: false, max: 120 });
    const email = normalizeEmail(req.body.email);
    const password = req.body.password;

    if (!name) return res.status(400).json({ message: 'Name is required' });
    if (!isValidEmail(email)) return res.status(400).json({ message: 'A valid email address is required' });

    const { isStrongPassword } = require('../utils/validation');
    if (!isStrongPassword(password)) {
      return res.status(400).json({ message: 'Password must be at least 10 characters and include upper, lower, number, and symbol' });
    }

    const exists = await User.findOne({ email });
    const hashed = await bcrypt.hash(password, 12); // done in both cases, so the reply takes the same time
    if (exists) return res.status(201).json(REGISTER_REPLY);

    await User.create({
      name,
      email,
      password: hashed,
      role: 'viewer',
      isActive: false // Pending approval
    });

    res.status(201).json(REGISTER_REPLY);
  } catch (err) {
    if (err?.code === 11000) return res.status(201).json(REGISTER_REPLY);
    console.error('register failed:', err);
    res.status(500).json({ message: 'Unable to register right now.' });
  }
});

// GET /api/auth/me
router.get('/me', protect, (req, res) => {
  res.json({ user: req.user });
});

// ── Forgot password ──────────────────────────────────────────────────────────────────────────────
// No email is sent by this system, so reset works through WhatsApp:
//  * the account has a WhatsApp number -> a 6-digit code goes to that number (valid 10 min, 5 tries)
//  * no number (or WhatsApp is down)   -> the admin is told (WhatsApp + Inbox) and resets it from the Users page
// The reply is identical in every case, so this cannot be used to find out which emails/phones have accounts.
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_CODE_TRIES = 5;
const hashCode = (code) => require('crypto').createHash('sha256').update(`${process.env.JWT_SECRET}:${code}`).digest('hex');

async function findByLogin(id) {
  const raw = String(id || '').trim().slice(0, 120);
  if (!raw) return null;
  if (raw.includes('@')) return isValidEmail(normalizeEmail(raw)) ? User.findOne({ email: normalizeEmail(raw), isActive: { $ne: false } }) : null;
  const { normalizePhone } = require('../services/whatsapp');
  const phone = normalizePhone(raw);
  return phone.length >= 10 ? User.findOne({ phone, isActive: { $ne: false } }) : null;
}

// POST /api/auth/forgot-password { login } (email or WhatsApp number)
router.post('/forgot-password', async (req, res) => {
  try {
    const login = req.body.login ?? req.body.email;
    if (!String(login || '').trim()) return res.status(400).json({ message: 'Enter your email or WhatsApp number' });
    res.json(RESET_REPLY); // answer at once and the same way for everyone; the work below happens after
    const user = await findByLogin(login);
    if (!user) return;

    const { sendText, notifyManager } = require('../services/whatsapp');
    let sent = false;
    if (user.phone) {
      // At most one code every 2 minutes, and none until a used-up one expires: stops message spam and endless guessing.
      const left = user.resetPasswordExpire ? user.resetPasswordExpire.getTime() - Date.now() : 0;
      if (left > CODE_TTL_MS - 2 * 60 * 1000 || (left > 0 && (user.resetAttempts || 0) >= MAX_CODE_TRIES)) return;
      const code = String(require('crypto').randomInt(0, 1000000)).padStart(6, '0');
      user.resetPasswordToken = hashCode(code);
      user.resetPasswordExpire = new Date(Date.now() + CODE_TTL_MS);
      user.resetAttempts = 0;
      await user.save();
      const r = await sendText(user.phone, `🔑 Password reset code: *${code}*\nపాస్‌వర్డ్ మార్చే కోడ్: *${code}*\n\nValid for 10 minutes. Do not share it with anyone. / ఈ కోడ్ ఎవరికీ చెప్పకండి.`).catch((e) => ({ ok: false, error: e.message }));
      sent = !!r?.ok;
      if (!sent) console.error('reset code WhatsApp send failed:', r?.error);
    }
    if (!sent) {
      const note = `🔑 ${user.name} (${user.email}, ${user.role}) forgot their password and has no working WhatsApp number on the account. Please set a new password for them in Users.`;
      // notifyManager pings WhatsApp in work hours and parks it in the Inbox after hours; keep one Inbox entry either way.
      const r = await notifyManager(note).catch(() => ({ queued: false }));
      if (!r.queued) await require('../models/InboxMessage').create({ fromName: 'Password reset', kind: 'system', body: note }).catch(() => {});
    }
  } catch (err) {
    console.error('forgot-password failed:', err);
    if (!res.headersSent) res.status(500).json({ message: 'Unable to process the request right now.' });
  }
});

// POST /api/auth/reset-password { login, code, password }
router.post('/reset-password', async (req, res) => {
  try {
    const bad = () => res.status(400).json({ message: 'Wrong or expired code. Ask for a new code.' });
    const code = String(req.body.code || '').replace(/\D/g, '');
    if (code.length !== 6) return bad();
    const { isStrongPassword } = require('../utils/validation');
    if (!isStrongPassword(req.body.password)) { // checked first, so a weak password does not use up a try
      return res.status(400).json({ message: 'Password must be at least 10 characters and include upper, lower, number, and symbol' });
    }
    const user = await findByLogin(req.body.login);
    if (!user || !user.resetPasswordToken || !user.resetPasswordExpire || user.resetPasswordExpire < new Date()) return bad();

    // Count the try in the database before checking it, so many guesses sent at the same moment cannot pass the limit.
    const counted = await User.updateOne({ _id: user._id, resetPasswordToken: user.resetPasswordToken, resetAttempts: { $lt: MAX_CODE_TRIES } }, { $inc: { resetAttempts: 1 } });
    if (!counted.modifiedCount) return bad();

    const crypto = require('crypto');
    const a = Buffer.from(hashCode(code)); const b = Buffer.from(user.resetPasswordToken);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return bad();
    user.password = await bcrypt.hash(req.body.password, 12);
    user.passwordChangedAt = new Date(); // signs out every session issued before the reset
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;
    user.resetAttempts = 0;
    await user.save();
    res.json({ message: 'Password changed. You can sign in now.' });
  } catch (err) {
    console.error('reset-password failed:', err);
    res.status(500).json({ message: 'Unable to reset the password right now.' });
  }
});

module.exports = router;
