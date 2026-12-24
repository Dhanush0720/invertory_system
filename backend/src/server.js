const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
// Safe by default: development shortcuts (any-origin CORS, unsigned webhooks, admin seed, weak secrets) need an explicit
// NODE_ENV=development, and never apply on Render (which always sets RENDER=true), whatever its settings say.
const ON_RENDER = process.env.RENDER === 'true';
if (ON_RENDER || !['development', 'test'].includes(process.env.NODE_ENV)) process.env.NODE_ENV = 'production';
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const mongoSanitize = require('express-mongo-sanitize');
const dns = require('node:dns');

// Force IPv4 to avoid common IPv6 resolution issues on Windows
dns.setDefaultResultOrder('ipv4first');
// Use Google's Public DNS
dns.setServers(['8.8.8.8', '8.8.4.4']);

const app = express();
app.disable('x-powered-by');

// The live website is always allowed, so a missing or wrong FRONTEND_URL cannot lock everyone out.
const LIVE_SITE = 'https://invertory-system-zeta.vercel.app';
const frontendOrigins = `${process.env.FRONTEND_URL || 'http://localhost:3000'},${LIVE_SITE}`
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, '')) // browsers send Origin without a trailing slash
  .filter(Boolean);

function isDevLanOrigin(origin = '') {
  return /^https?:\/\/((localhost|127\.0\.0\.1)|(192\.168\.\d{1,3}\.\d{1,3})|(10\.\d{1,3}\.\d{1,3}\.\d{1,3})|(172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}))(:\d+)?\/?$/i.test(origin);
}

function isAllowedCorsOrigin(origin) {
  if (!origin) return true;
  if (frontendOrigins.includes(origin)) return true;
  if (process.env.NODE_ENV !== 'production' && process.env.DEV_CORS_ALLOW_ALL === 'true') return true;
  if (process.env.NODE_ENV !== 'production' && isDevLanOrigin(origin)) return true;
  return false;
}

const apiLimiter = rateLimit({
  windowMs: Number(process.env.API_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.API_RATE_LIMIT_MAX) || 300,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  message: { message: 'Too many requests. Please try again later.' }
});

const authLimiter = rateLimit({
  windowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 10,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  message: { message: 'Too many login attempts. Please try again later.' }
});

// AI endpoints call paid Gemini APIs: cap them per user/IP so one account cannot burn the quota.
const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.AI_RATE_LIMIT_MAX) || 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  message: { message: 'AI request limit reached. Please try again later.' }
});

const { startScheduler } = require('./jobs/agentJob');

if (process.env.TRUST_PROXY === 'true' || ON_RENDER) { // otherwise every visitor shares the proxy's address and one rate limit
  app.set('trust proxy', 1);
}

// This server only returns JSON and uploaded files, so it can use a very strict CSP.
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    useDefaults: false,
    directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] }
  },
  hsts: { maxAge: 31536000, includeSubDomains: true },
  referrerPolicy: { policy: 'no-referrer' }
}));
// Auth uses a Bearer header, not cookies, so the browser never needs to send credentials cross-origin.
app.use(cors({
  origin(origin, callback) {
    if (isAllowedCorsOrigin(origin)) return callback(null, true);
    return callback(new Error('Origin not allowed by CORS'));
  },
  credentials: false
}));
app.use(apiLimiter);
app.use('/api/auth', express.json({ limit: '20kb' })); // sign-in needs no big bodies, and anyone can call it
app.use(express.json({
  limit: '10mb',
  verify: (req, res, buf) => { if (req.originalUrl.startsWith('/api/whatsapp')) req.rawBody = buf; } // needed to verify Meta's signature
}));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
// Must come AFTER the body parsers: before them there is no body yet, so {"$ne": null} went through untouched.
app.use(mongoSanitize({ replaceWith: '_' }));

// Every unauthenticated account endpoint is brute-force/abuse prone, not only login.
['/api/auth/login', '/api/auth/register', '/api/auth/forgot-password', '/api/auth/reset-password'].forEach((p) => app.use(p, authLimiter));
['/api/alerts/ask', '/api/agents/vision', '/api/agents/forecast', '/api/ops/voice-usage', '/api/ops/parse-usage'].forEach((p) => app.use(p, aiLimiter));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/items', require('./routes/items'));
app.use('/api/mess', require('./routes/messRoutes'));
app.use('/api/distributions', require('./routes/distributions'));
app.use('/api/users', require('./routes/users'));
app.use('/api/dashboard', require('./routes/dashboard').router);
app.use('/api/master', require('./routes/masterRoutes'));
app.use('/api/locations', require('./routes/locationRoutes'));
app.use('/api/alerts', require('./routes/alertRoutes'));
app.use('/api/agents', require('./routes/agentRoutes'));
app.use('/api/uploads', require('./routes/uploadRoutes'));
app.use('/api/audit', require('./routes/audit'));
app.use('/api/jobs', require('./routes/jobs'));
app.use('/api/staff', require('./routes/staff'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/ops', require('./routes/ops'));
app.use('/api/whatsapp', require('./routes/whatsappRoutes'));

app.get('/', (req, res) => res.json({ message: 'College Inventory API Running' }));
app.get('/healthz', (req, res) => res.json({ status: 'ok' }));

// Unknown routes get a plain JSON 404 instead of Express's HTML page.
app.use((req, res) => res.status(404).json({ message: 'Not found' }));

app.use((err, req, res, next) => {
  if (!err) return next();
  if (err.name === 'MulterError') {
    return res.status(400).json({ message: err.message });
  }
  if (err.message === 'Origin not allowed by CORS') {
    return res.status(403).json({ message: err.message });
  }
  if (err.message && err.message.startsWith('Only PDF, JPEG, PNG, and WEBP')) {
    return res.status(400).json({ message: err.message });
  }
  // Client errors from body parsing (bad JSON, body too large) keep their status but never their internals.
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ message: err.type === 'entity.too.large' ? 'Request body too large' : 'Malformed request' });
  }
  console.error(err);
  return res.status(500).json({ message: 'Internal server error' });
});

function validateRequiredEnv() {
  const required = ['MONGODB_URI', 'JWT_SECRET'];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) {
    console.error(`Missing required environment variables: ${missing.join(', ')}`);
    process.exit(1);
  }
  const secret = process.env.JWT_SECRET;
  if (secret.length < 32 || /^(your_|change|secret|test|12345)/i.test(secret)) {
    const msg = 'JWT_SECRET is weak or still a placeholder. Generate one with: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"';
    if (process.env.NODE_ENV === 'production') { console.error(msg); process.exit(1); }
    console.warn(`WARNING: ${msg}`);
  }
  if (process.env.NODE_ENV === 'production' && process.env.WA_TOKEN && !process.env.WA_APP_SECRET) {
    console.warn('WARNING: WA_APP_SECRET is not set, so incoming WhatsApp webhooks will be rejected (they cannot be verified).');
  }
  if (process.env.NODE_ENV === 'production' && process.env.OPENWA_API_KEY && !process.env.OPENWA_WEBHOOK_SECRET) {
    console.warn('WARNING: OPENWA_WEBHOOK_SECRET is not set, so incoming messages from OpenWA will be rejected (they cannot be verified).');
  }
}

async function seedAdmin() {
  if (process.env.ALLOW_DEFAULT_ADMIN_SEED !== 'true') return;
  if (process.env.NODE_ENV === 'production') {
    console.warn('Skipping default admin seed in production for security.');
    return;
  }

  const User = require('./models/User');
  const bcrypt = require('bcryptjs');
  const email = (process.env.DEFAULT_ADMIN_EMAIL || 'admin@college.edu').trim().toLowerCase();
  const password = process.env.DEFAULT_ADMIN_PASSWORD;

  if (!password || password.length < 10) {
    console.warn('Skipping default admin seed because DEFAULT_ADMIN_PASSWORD is missing or too short.');
    return;
  }

  const existing = await User.findOne({ role: 'admin' });
  if (!existing) {
    const hashed = await bcrypt.hash(password, 12);
    await User.create({
      name: 'Admin',
      email,
      password: hashed,
      role: 'admin'
    });
    console.log(`Seeded default admin user for ${email}`);
  }
}

validateRequiredEnv();

mongoose.connect(process.env.MONGODB_URI)
  .then(async () => {
    console.log('MongoDB Connected');
    await seedAdmin();

    const PORT = process.env.PORT || 5000;
    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
      startScheduler();
    });
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err);
    process.exit(1);
  });
