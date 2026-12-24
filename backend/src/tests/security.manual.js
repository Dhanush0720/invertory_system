// Security checks against the real server (src/server.js) on a throwaway LOCAL database, which is erased first.
//   MONGODB_URI=mongodb://127.0.0.1:27018/test_sec node src/tests/security.manual.js
const uri = process.env.MONGODB_URI || '';
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/test_\w+$/.test(uri)) { console.error('Refusing to run: MONGODB_URI must be a local database whose name starts with test_'); process.exit(1); }
const assert = require('node:assert');
const crypto = require('node:crypto');
const path = require('node:path');
const { spawn } = require('node:child_process');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const SECRET = crypto.randomBytes(48).toString('hex');
const PASS = `Aa1!${crypto.randomBytes(8).toString('hex')}`;
const M = (n) => require('../models/' + n);
let passed = 0; const children = [];
const step = async (name, fn) => { try { await fn(); passed++; console.log('  ✓', name); } catch (e) { console.error('  ✗', name, '\n    ', e.message); process.exitCode = 1; } };

// Every setting that could reach a real service is overridden, so the local .env file cannot leak into the test.
function start(port, extra = {}) {
  const env = { ...process.env, PORT: String(port), MONGODB_URI: uri, JWT_SECRET: SECRET, NODE_ENV: 'development', RENDER: '', ENABLE_SCHEDULER: 'false', WA_DRY_RUN: 'true', GEMINI_API_KEY: '', OPENWA_API_KEY: '',
    OPENWA_WEBHOOK_SECRET: '', WA_TOKEN: '', WA_APP_SECRET: '', WHATSAPP_API_KEY: '', WHATSAPP_NUMBER: '', MANAGER_PHONE: '', JOBS_API_KEY: '', TRUST_PROXY: '', FRONTEND_URL: 'http://localhost:3000',
    DEV_CORS_ALLOW_ALL: '', ALLOW_DEFAULT_ADMIN_SEED: '', WA_ALLOW_UNSIGNED_WEBHOOK: '', AUTH_RATE_LIMIT_MAX: '1000', API_RATE_LIMIT_MAX: '5000', AI_RATE_LIMIT_MAX: '60', ...extra };
  const p = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env });
  children.push(p); p.log = '';
  return new Promise((ok) => {
    const on = (d) => { p.log += d; if (/Server running/.test(p.log)) ok(p); };
    p.stdout.on('data', on); p.stderr.on('data', on); p.on('exit', (code) => { p.code = code; ok(p); });
  });
}
const call = async (port, method, url, { token, body, headers } = {}) => {
  const r = await fetch(`http://127.0.0.1:${port}${url}`, { method, headers: { ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body instanceof FormData ? body : typeof body === 'string' ? body : body && JSON.stringify(body) });
  const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json, headers: r.headers };
};

(async () => {
  await mongoose.connect(uri); await mongoose.connection.dropDatabase();
  const hash = await bcrypt.hash(PASS, 4);
  const users = {}; const tok = {};
  for (const role of ['admin', 'staff', 'mess', 'mess_staff', 'viewer']) {
    users[role] = await M('User').create({ name: role, email: `${role}@test.local`, password: hash, role });
    tok[role] = jwt.sign({ id: users[role]._id }, SECRET);
  }
  const vendor = await M('Vendor').create({ name: 'Shop', phone: '919888800001' });
  const rice = await M('MessItem').create({ name: 'Rice', category: 'GROCERY', uom: 'Kg', quantity: 100, costPerUnit: 50, vendor: vendor._id });
  const pen = await M('Item').create({ itemName: 'Pen', quantityPurchased: 10, addedBy: users.admin._id });
  const book = await M('Item').create({ itemName: 'Book', quantityPurchased: 3, addedBy: users.admin._id });
  const left = async (i) => (await M('Item').findById(i._id)).quantityRemaining;
  const A = 5601, P = 5602, L = 5603;
  const [, prod] = await Promise.all([start(A), start(P, { NODE_ENV: 'development', RENDER: 'true', DEV_CORS_ALLOW_ALL: 'true', WA_ALLOW_UNSIGNED_WEBHOOK: 'true' }), start(L, { AUTH_RATE_LIMIT_MAX: '' })]);
  const a = (m, u, o) => call(A, m, u, o);

  console.log('\nWho can open what');
  const INV = ['admin', 'staff', 'viewer']; const MESS = [...INV, 'mess']; const OPS = ['admin', 'staff', 'mess', 'viewer']; const ALL = Object.keys(tok);
  const table = { '/api/users': ['admin'], '/api/audit': ['admin'], '/api/items': INV, [`/api/items/${pen._id}`]: INV, '/api/items/autocomplete?q=pe': INV, '/api/distributions': INV, '/api/dashboard/stats': INV,
    '/api/locations': INV, '/api/locations/hierarchy': INV, '/api/alerts': INV, '/api/master/data/suggestions': INV, '/api/master/vendors': MESS, '/api/mess/purchases': MESS, '/api/mess/consumption': MESS,
    '/api/mess/served-logs': MESS, '/api/mess/groceries-supplies': MESS, '/api/mess/vegetable-logs': MESS, '/api/mess/menu': MESS, '/api/mess/forecast': MESS, [`/api/mess/items/${rice._id}/history`]: MESS,
    '/api/mess/items': ALL, '/api/mess/adjustments': ['admin', 'mess', 'mess_staff'], '/api/staff': OPS, '/api/staff/attendance': OPS, '/api/staff/leaves': OPS, '/api/orders': ALL, '/api/orders/suggest': ['admin', 'mess'],
    '/api/ops/today': OPS, '/api/ops/inbox': OPS, '/api/ops/stock-status': OPS, '/api/ops/forecast': OPS };
  await step(`${Object.keys(table).length} read addresses x 5 roles, and nobody without signing in`, async () => {
    for (const [url, roles] of Object.entries(table)) {
      assert.equal((await a('GET', url)).status, 401, `no sign-in: ${url}`);
      await Promise.all(ALL.map(async (r) => assert.equal((await a('GET', url, { token: tok[r] })).status, roles.includes(r) ? 200 : 403, `${r} ${url}`)));
    }
  });
  await step('kitchen staff see their order lists without prices or supplier contacts', async () => {
    await M('SupplierOrder').create({ code: 'ORD-T-1', vendor: vendor._id, requestedBy: 'Cook', neededFor: '2026-12-30', lines: [{ item: rice._id, name: 'Rice', qty: 5, uom: 'Kg', unitPrice: 50 }] });
    const cook = (await a('GET', '/api/orders', { token: tok.mess_staff })).body; assert.equal(cook.length, 1); assert.equal(cook[0].lines[0].qty, 5);
    assert.doesNotMatch(JSON.stringify(cook), /unitPrice|vendor|9198888|message/); assert.match(JSON.stringify((await a('GET', '/api/orders', { token: tok.mess })).body), /919888800001/);
  });
  await step('viewers cannot change anything; kitchen staff cannot buy, receive goods or manage people', async () => {
    const id = pen._id;
    for (const [m, u] of [['POST', '/api/items'], ['PUT', `/api/items/${id}`], ['DELETE', `/api/items/${id}`], ['POST', '/api/items/bulk-delete'], ['POST', '/api/items/bulk-distribute'], ['POST', '/api/items/bulk-import'], ['POST', '/api/distributions'],
      ['POST', '/api/users'], ['PUT', `/api/users/${id}`], ['DELETE', `/api/users/${id}`], ['POST', '/api/mess/items'], ['POST', '/api/mess/purchases'], ['PUT', '/api/mess/menu/Monday'], ['POST', '/api/mess/bulk-import-items'], ['POST', '/api/mess/bulk-import-purchases'],
      ['POST', '/api/orders'], ['POST', `/api/orders/${id}/approve`], ['POST', `/api/orders/${id}/receive`], ['POST', '/api/staff'], ['POST', '/api/staff/attendance'], ['POST', '/api/master/vendors'], ['POST', '/api/locations'], ['POST', '/api/ops/digest/send'], ['POST', '/api/agents/vision'], ['POST', `/api/uploads/item/${id}`]])
      for (const r of ['viewer', 'mess_staff']) assert.equal((await a(m, u, { token: tok[r], body: {} })).status, 403, `${r} ${m} ${u}`);
  });
  await step('kitchen staff see stock names and amounts but no price or supplier; no password data anywhere', async () => {
    const cook = (await a('GET', '/api/mess/items', { token: tok.mess_staff })).body[0];
    assert.equal(cook.name, 'Rice'); assert.equal(cook.quantity, 100); assert.equal(cook.costPerUnit, undefined); assert.equal(cook.vendor, undefined);
    assert.equal((await a('GET', '/api/mess/items', { token: tok.mess })).body[0].vendor.name, 'Shop');
    for (const u of ['/api/users', '/api/auth/me']) assert.doesNotMatch(JSON.stringify((await a('GET', u, { token: tok.admin })).body), /\$2[aby]\$|resetPassword|"password"/);
  });

  console.log('\nSign-in');
  await step('forged tokens are refused (no signature, other algorithm, wrong secret, expired)', async () => {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'); const id = users.admin._id;
    for (const t of [`${b64({ alg: 'none', typ: 'JWT' })}.${b64({ id })}.`, jwt.sign({ id }, SECRET, { algorithm: 'HS512' }), jwt.sign({ id }, 'your_super_secret_key_change_this_in_production'), jwt.sign({ id }, SECRET, { expiresIn: -5 })])
      assert.equal((await a('GET', '/api/users', { token: t })).status, 401);
  });
  await step('sign-in works, wrong password and unknown email look the same, objects are refused', async () => {
    const login = (email, password) => a('POST', '/api/auth/login', { body: { email, password } });
    assert.equal((await login('admin@test.local', PASS)).status, 200);
    const x = await login('admin@test.local', 'wrong'); const y = await login('nobody@test.local', 'wrong');
    assert.equal(x.status, 401); assert.deepEqual(x.body, y.body);
    assert.equal((await login({ $ne: null }, { $ne: null })).status, 400);
  });
  await step('registering does not reveal who has an account, and cannot choose a role', async () => {
    const reg = (email) => a('POST', '/api/auth/register', { body: { name: 'New', email, password: PASS, role: 'admin', isActive: true } });
    const fresh = await reg('new@test.local'); const taken = await reg('admin@test.local');
    assert.equal(fresh.status, 201); assert.equal(taken.status, 201); assert.deepEqual(fresh.body, taken.body);
    const u = await M('User').findOne({ email: 'new@test.local' }); assert.equal(u.role, 'viewer'); assert.equal(u.isActive, false);
    assert.equal((await a('POST', '/api/auth/login', { body: { email: 'new@test.local', password: PASS } })).status, 403);
    assert.ok(u.password.startsWith('$2') && u.password !== PASS); assert.equal(bcrypt.getRounds(u.password), 12);
  });
  const codeHash = (c) => crypto.createHash('sha256').update(`${SECRET}:${c}`).digest('hex');
  const reset = (code, password = PASS) => a('POST', '/api/auth/reset-password', { body: { login: 'viewer@test.local', code, password } });
  const arm = (extra = {}) => M('User').updateOne({ _id: users.viewer._id }, { $set: { phone: '919777700009', resetPasswordToken: codeHash('123456'), resetPasswordExpire: new Date(Date.now() + 6e5), resetAttempts: 0, ...extra } });
  await step('30 reset guesses at the same moment: only 5 count, then even the right code is refused', async () => {
    await arm(); await Promise.all(Array.from({ length: 30 }, (_, i) => reset(String(i).padStart(6, '0'))));
    assert.equal((await M('User').findById(users.viewer._id)).resetAttempts, 5); assert.equal((await reset('123456')).status, 400);
  });
  await step('a used-up or just-sent code is not replaced, so guessing cannot go on for ever', async () => {
    const before = (await M('User').findById(users.viewer._id)).resetPasswordToken;
    await a('POST', '/api/auth/forgot-password', { body: { login: 'viewer@test.local' } }); await new Promise((r) => setTimeout(r, 300));
    assert.equal((await M('User').findById(users.viewer._id)).resetPasswordToken, before);
    await arm({ resetPasswordExpire: new Date(Date.now() + 5 * 6e4) }); // sent 5 minutes ago: a new one is allowed
    await a('POST', '/api/auth/forgot-password', { body: { login: 'viewer@test.local' } }); await new Promise((r) => setTimeout(r, 300));
    assert.notEqual((await M('User').findById(users.viewer._id)).resetPasswordToken, codeHash('123456'));
  });
  await step('the right code works once, a weak password uses no try, and old sessions end', async () => {
    await arm(); assert.equal((await reset('123456', 'weak')).status, 400); assert.equal((await M('User').findById(users.viewer._id)).resetAttempts, 0);
    const old = jwt.sign({ id: users.viewer._id, iat: Math.floor(Date.now() / 1000) - 60 }, SECRET);
    assert.equal((await reset('123456')).status, 200); assert.equal((await reset('123456')).status, 400);
    assert.equal((await a('GET', '/api/auth/me', { token: old })).status, 401);
    tok.viewer = jwt.sign({ id: users.viewer._id }, SECRET); // signs in again
  });
  await step('switching an account off takes effect at once; the text "false" is refused', async () => {
    const put = (isActive) => a('PUT', `/api/users/${users.staff._id}`, { token: tok.admin, body: { isActive } });
    assert.equal((await put('false')).status, 400); assert.equal((await put(false)).status, 200);
    assert.equal((await a('GET', '/api/items', { token: tok.staff })).status, 401); assert.equal((await put(true)).status, 200);
  });
  await step('11th sign-in attempt in 15 minutes is blocked', async () => {
    const codes = []; for (let i = 0; i < 12; i++) codes.push((await call(L, 'POST', '/api/auth/login', { body: { email: 'admin@test.local', password: 'x' } })).status);
    assert.deepEqual(codes, [...Array(10).fill(401), 429, 429]);
  });

  console.log('\nInput');
  await step('database operators in the body do nothing', async () => {
    const r = await a('POST', '/api/mess/purchases', { token: tok.mess, body: { item: { $ne: null }, uom: 'Kg', quantityPurchased: 50 } });
    assert.ok(r.status >= 400 && r.status < 500, `got ${r.status}`); assert.equal((await M('MessItem').findById(rice._id)).quantity, 100);
    assert.equal((await a('POST', '/api/items/bulk-delete', { token: tok.admin, body: { ids: [{ $ne: null }] } })).status, 400); assert.equal(await M('Item').countDocuments(), 2);
  });
  await step('a purchase with a bad date adds no stock; a good one does', async () => {
    const buy = (purchaseDate) => a('POST', '/api/mess/purchases', { token: tok.mess, body: { item: rice._id, uom: 'Kg', quantityPurchased: 5, unitPrice: 10, purchaseDate } });
    assert.equal((await buy('nonsense')).status, 400); assert.equal((await M('MessItem').findById(rice._id)).quantity, 100);
    const ok = await buy('2026-12-01'); assert.equal(ok.status, 201); assert.equal(ok.body.totalCost, 50); assert.equal((await M('MessItem').findById(rice._id)).quantity, 105);
  });
  await step('bulk distribution is all-or-nothing and cannot oversell when sent twice at once', async () => {
    const send = (items, extra) => a('POST', '/api/items/bulk-distribute', { token: tok.staff, body: { department: 'CSE', items, ...extra } });
    assert.equal((await send([{ itemId: pen._id, quantity: 4 }, { itemId: book._id, quantity: 99 }])).status, 400);
    assert.equal(await left(pen), 10); assert.equal(await M('Distribution').countDocuments(), 0);
    assert.equal((await send([{ itemId: pen._id, quantity: 1 }], { department: { $gt: '' } })).status < 500, true); await M('Distribution').deleteMany({}); await M('Item').updateOne({ _id: pen._id }, { quantityRemaining: 10 });
    const rs = await Promise.all(Array.from({ length: 5 }, () => send([{ itemId: pen._id, quantity: 4 }]))); assert.equal(rs.filter((r) => r.status === 200).length, 2); assert.equal(await left(pen), 2);
  });
  await step('returning the same goods 5 times at once gives the stock back once', async () => {
    const d = await M('Distribution').findOne({ item: pen._id }); const rs = await Promise.all(Array.from({ length: 5 }, () => a('POST', `/api/distributions/${d._id}/return`, { token: tok.staff, body: { quantityReturned: 4 } })));
    assert.equal(rs.filter((r) => r.status === 200).length, 1); assert.equal(await left(pen), 6);
  });
  await step('editing an item: cannot go below what was given out; a normal edit works', async () => {
    const put = (q) => a('PUT', `/api/items/${pen._id}`, { token: tok.staff, body: { itemName: 'Pen', quantityPurchased: q, varianceReason: 'count' } });
    assert.equal((await put(1)).status, 400); const r = await put(12); assert.equal(r.status, 200); assert.equal(r.body.quantityRemaining, 8);
  });
  await step('negative import rows are rejected; menu days are checked', async () => {
    const r = await a('POST', '/api/mess/bulk-import-items', { token: tok.mess, body: { items: [{ name: 'Rice', quantity: -50 }, { name: 'Dal', quantity: 5 }] } }); assert.equal(r.body.failed, 1); assert.equal(r.body.imported, 1);
    const it = await a('POST', '/api/items/bulk-import', { token: tok.staff, body: { items: [{ itemName: 'A', quantityPurchased: -1 }, { itemName: 'B', quantityPurchased: 2 }] } }); assert.ok(it.status < 300); assert.equal(await M('Item').countDocuments(), 3);
    const meals = { lunch: { name: 'Rice', ingredients: [{ itemName: 'rice', perStudentQtyGrams: 100 }] } };
    assert.equal((await a('PUT', '/api/mess/menu/Funday', { token: tok.mess, body: { meals } })).status, 400); assert.equal((await a('PUT', '/api/mess/menu/Monday', { token: tok.mess, body: { meals } })).status, 200);
  });
  await step('a web page renamed to .png is refused; a real PNG is accepted and private', async () => {
    const up = (content) => { const f = new FormData(); f.append('document', new Blob([content], { type: 'image/png' }), 'x.png'); return a('POST', `/api/uploads/item/${pen._id}`, { token: tok.staff, body: f }); };
    assert.equal((await up('<script>alert(1)</script>')).status, 400);
    const ok = await up(Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(20)])); assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal((await a('GET', ok.body.documentUrl)).status, 401); assert.equal((await a('GET', ok.body.documentUrl, { token: tok.mess_staff })).status, 403);
    const g = await a('GET', ok.body.documentUrl, { token: tok.viewer }); assert.equal(g.status, 200); assert.equal(g.headers.get('x-content-type-options'), 'nosniff');
    require('node:fs').unlinkSync(path.join(__dirname, '../../uploads', path.basename(ok.body.documentUrl)));
    assert.equal((await a('GET', '/api/uploads/file/..%2f..%2f.env', { token: tok.admin })).status, 404);
  });
  await step('errors do not reveal database details; big sign-in bodies are refused', async () => {
    const r = await a('GET', '/api/items/not-an-id', { token: tok.admin }); assert.equal(r.status, 400); assert.doesNotMatch(JSON.stringify(r.body), /Cast|ObjectId|model/i);
    assert.equal((await a('POST', '/api/auth/login', { body: { email: 'x'.repeat(30000), password: 'x' } })).status, 413); assert.equal((await a('POST', '/api/auth/login', { body: '{bad' })).status, 400);
  });

  console.log('\nHosting settings');
  const origin = async (port, o) => (await call(port, 'GET', '/healthz', { headers: { Origin: o } })).headers.get('access-control-allow-origin');
  await step('on Render, development settings are ignored: only the real website may call the API', async () => {
    assert.ok(/Server running/.test(prod.log), prod.log);
    for (const o of ['https://evil.example', 'http://192.168.1.5:3000', 'https://invertory-system-zeta.vercel.app.evil.example']) assert.equal(await origin(P, o), null, o);
    assert.equal(await origin(P, 'https://invertory-system-zeta.vercel.app'), 'https://invertory-system-zeta.vercel.app');
    for (const o of ['http://localhost:3000', 'http://127.0.0.1:5000/', 'http://192.168.1.5:3000', 'http://10.0.0.7:3000']) assert.equal(await origin(A, o), o, `development ${o}`);
    for (const o of ['https://evil.example', 'http://192.168.1.5.evil.example', 'http://localhost.evil.example']) assert.equal(await origin(A, o), null, `development ${o}`);
    for (const u of ['/api/whatsapp/webhook', '/api/whatsapp/openwa']) assert.equal((await call(P, 'POST', u, { body: {} })).status, 401);
    assert.notEqual((await call(P, 'POST', '/api/jobs/tick')).status, 200);
  });
  await step('security headers are set', async () => {
    const h = (await call(P, 'GET', '/healthz')).headers;
    assert.match(h.get('content-security-policy'), /default-src 'none'/); assert.match(h.get('strict-transport-security'), /max-age=31536000/); assert.equal(h.get('x-powered-by'), null);
  });
  await step('live mode refuses to start with the old placeholder secret, also when NODE_ENV is missing', async () => {
    const weak = { JWT_SECRET: 'your_super_secret_key_change_this_in_production' };
    const [x, y] = await Promise.all([start(5604, { ...weak, RENDER: 'true' }), start(5605, { ...weak, NODE_ENV: '' })]); assert.equal(x.code, 1); assert.equal(y.code, 1);
  });
  console.log(`\n${passed} checks passed${process.exitCode ? ', SOME FAILED' : ''}`);
})().catch((e) => { console.error('FATAL', e); process.exitCode = 1; }).finally(async () => { children.forEach((c) => c.kill()); await mongoose.disconnect(); });
