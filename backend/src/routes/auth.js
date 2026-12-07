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
const RESET_REPLY = { message: 'If an account exists with that email, a password reset link has been sent to the administrator.' };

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
    if (exists) return res.status(400).json({ message: 'Email address already registered' });

    const hashed = await bcrypt.hash(password, 12);
    const user = await User.create({
      name,
      email,
      password: hashed,
      role: 'viewer',
      isActive: false // Pending approval
    });

    res.status(201).json({
      message: 'Registration successful! Your account is pending administrator approval.',
      user: { id: user._id, name: user.name, email: user.email, role: user.role }
    });
  } catch (err) {
    if (err?.code === 11000) return res.status(400).json({ message: 'Email address already registered' });
    console.error('register failed:', err);
    res.status(500).json({ message: 'Unable to register right now.' });
  }
});

// GET /api/auth/me
router.get('/me', protect, (req, res) => {
  res.json({ user: req.user });
});

// POST /api/auth/forgot-password
router.post('/forgot-password', async (req, res) => {
  try {
    const crypto = require('crypto');
    const email = normalizeEmail(req.body.email);
    if (!email || !isValidEmail(email)) {
      return res.status(400).json({ message: 'A valid email address is required' });
    }

    const user = await User.findOne({ email });
    if (!user) return res.json(RESET_REPLY);

    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetPasswordToken = crypto.createHash('sha256').update(resetToken).digest('hex');
    user.resetPasswordExpire = Date.now() + 15 * 60 * 1000; // 15 mins

    await user.save();

    const resetUrl = `${process.env.FRONTEND_URL ? process.env.FRONTEND_URL.split(',')[0] : 'http://localhost:3000'}/reset-password/${resetToken}`;
    const logMsg = `🔑 Nirvahana Password Recovery Link for ${user.email}:\n${resetUrl}`;
    
    // The reset link is a password-equivalent secret: never write it to production logs.
    if (!isProduction()) console.log(logMsg);

    const { triggerWhatsAppNotification } = require('../utils/whatsappHelper');
    triggerWhatsAppNotification(null, null, null, logMsg).catch(err => {
      console.log('WhatsApp notification for recovery failed:', err.message);
    });

    res.json(RESET_REPLY);
  } catch (err) {
    console.error('forgot-password failed:', err);
    res.status(500).json({ message: 'Unable to process the request right now.' });
  }
});

// POST /api/auth/reset-password/:token
router.post('/reset-password/:token', async (req, res) => {
  try {
    const crypto = require('crypto');
    if (!/^[a-f0-9]{40,64}$/.test(req.params.token)) {
      return res.status(400).json({ message: 'Invalid or expired password recovery token.' });
    }
    const resetPasswordToken = crypto.createHash('sha256').update(req.params.token).digest('hex');

    const user = await User.findOne({
      resetPasswordToken,
      resetPasswordExpire: { $gt: Date.now() }
    });

    if (!user) {
      return res.status(400).json({ message: 'Invalid or expired password recovery token.' });
    }

    const password = req.body.password;
    const { isStrongPassword } = require('../utils/validation');
    if (!isStrongPassword(password)) {
      return res.status(400).json({ message: 'Password must be at least 10 characters and include upper, lower, number, and symbol' });
    }

    user.password = await bcrypt.hash(password, 12);
    user.passwordChangedAt = new Date(); // invalidates every token issued before the reset
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;

    await user.save();

    res.json({ message: 'Password reset successful! You can now log in.' });
  } catch (err) {
    console.error('reset-password failed:', err);
    res.status(500).json({ message: 'Unable to reset the password right now.' });
  }
});

module.exports = router;
