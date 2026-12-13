// Integration test against a real MongoDB-compatible server.
//   MONGODB_URI=mongodb://127.0.0.1:27018/test_inv WA_DRY_RUN=true MANAGER_PHONE=919999900000 JWT_SECRET=x node src/tests/integration.manual.js
process.env.WA_DRY_RUN = 'true'; process.env.MANAGER_PHONE = process.env.MANAGER_PHONE || '919999900000';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'integration-test-secret-integration-test-secret';
const assert = require('node:assert');
const mongoose = require('mongoose');
const express = require('express');
const jwt = require('jsonwebtoken');

let passed = 0;
const step = async (name, fn) => { try { await fn(); passed++; console.log('  ✓', name); } catch (e) { console.error('  ✗', name, '\n    ', e.message); process.exitCode = 1; } };

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  const M = (n) => require('../models/' + n);
  const { applyConsumption } = require('../services/consumption');
  const wa = require('../services/whatsapp');
  const { handleMessage } = require('../services/inbound');
  const att = require('../services/attendance');
  const orders = require('../services/orders');
  const { buildForecast } = require('../services/forecast');
  const { runStockCheck, evaluateMessItems } = require('../services/alertEngine');
  const { buildDigestData, digestText } = require('../services/digest');
  const { tick } = require('../jobs/agentJob');
  const { todayStr, dayName } = require('../services/time');

  const vendor = await M('Vendor').create({ name: 'Ravi Milk Dairy', phone: '919888800001' });
  const rice = await M('MessItem').create({ name: 'Rice', nameTelugu: 'బియ్యం', category: 'GROCERY', uom: 'Kg', quantity: 10, costPerUnit: 50, vendor: vendor._id });
  const oil = await M('MessItem').create({ name: 'Sunflower Oil', aliases: ['oil'], category: 'GROCERY', uom: 'Litre', quantity: 20 });
  const milk = await M('MessItem').create({ name: 'Milk', category: 'DAIRY', uom: 'Litre', quantity: 2, vendor: vendor._id, costPerUnit: 55 });

  console.log('\nConsumption service');
  await step('rejects negative / zero quantities', async () => {
    await assert.rejects(applyConsumption({ mealType: 'LUNCH', itemsUsed: [{ item: rice._id, qtyUsed: -5 }] }), /greater than 0/);
    await assert.rejects(applyConsumption({ mealType: 'LUNCH', itemsUsed: [{ item: rice._id, qtyUsed: 0 }] }), /greater than 0/);
    assert.equal((await M('MessItem').findById(rice._id)).quantity, 10);
  });
  await step('10 parallel requests of 3kg against 10kg stock: exactly 3 succeed, never negative', async () => {
    const rs = await Promise.allSettled(Array.from({ length: 10 }, () => applyConsumption({ mealType: 'LUNCH', itemsUsed: [{ item: rice._id, qtyUsed: 3 }] })));
    assert.equal(rs.filter((r) => r.status === 'fulfilled').length, 3);
    assert.equal((await M('MessItem').findById(rice._id)).quantity, 1);
    assert.equal(await M('MessConsumption').countDocuments(), 3);
  });
  await step('multi-item request is all-or-nothing (first item restored if second fails)', async () => {
    await assert.rejects(applyConsumption({ mealType: 'DINNER', itemsUsed: [{ item: oil._id, qtyUsed: 5 }, { item: rice._id, qtyUsed: 99 }] }), /Insufficient stock for Rice/);
    assert.equal((await M('MessItem').findById(oil._id)).quantity, 20);
  });
  await step('duplicate lines for one item are merged and checked together', async () => {
    await assert.rejects(applyConsumption({ mealType: 'DINNER', itemsUsed: [{ item: oil._id, qtyUsed: 15 }, { item: oil._id, qtyUsed: 15 }] }), /Insufficient/);
    await applyConsumption({ mealType: 'DINNER', itemsUsed: [{ item: oil._id, qtyUsed: 2 }, { item: oil._id, qtyUsed: 3 }] });
    assert.equal((await M('MessItem').findById(oil._id)).quantity, 15);
  });

  console.log('\nHTTP routes (mess items + distributions)');
  const User = M('User');
  const admin = await User.create({ name: 'Admin', email: 'a@x.com', password: 'Passw0rd!Passw0rd', role: 'admin' });
  const token = jwt.sign({ id: admin._id }, process.env.JWT_SECRET);
  const app = express(); app.use(express.json());
  app.use('/api/mess', require('../routes/messRoutes')); app.use('/api/distributions', require('../routes/distributions'));
  app.use('/api/staff', require('../routes/staff')); app.use('/api/orders', require('../routes/orders')); app.use('/api/ops', require('../routes/ops'));
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = async (method, path, body) => { const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => ({})) }; };

  await step('PUT mess item ignores non-whitelisted fields; quantity change needs a reason and is recorded', async () => {
    let r = await call('PUT', `/mess/items/${oil._id}`, { name: 'Sunflower Oil', quantity: 12, _id: 'x', __v: 99, createdAt: '2000-01-01' });
    assert.equal(r.status, 400); assert.match(r.body.message, /reason/i);
    r = await call('PUT', `/mess/items/${oil._id}`, { quantity: 12, varianceReason: 'spilled a can' });
    assert.equal(r.status, 200); assert.equal(r.body.quantity, 12);
    const adj = await M('StockAdjustment').find({ item: oil._id });
    assert.equal(adj.length, 1); assert.equal(adj[0].delta, -3); assert.equal(adj[0].reason, 'spilled a can');
  });
  await step('editing a field without sending quantity does not demand a reason', async () => {
    const r = await call('PUT', `/mess/items/${oil._id}`, { costPerUnit: 120 });
    assert.equal(r.status, 200); assert.equal(r.body.costPerUnit, 120);
  });
  await step('physical count endpoint sets stock and records the delta', async () => {
    const r = await call('POST', `/mess/items/${rice._id}/count`, { countedQty: 8.5, reason: 'Sunday count' });
    assert.equal(r.status, 200); assert.equal(r.body.item.quantity, 8.5); assert.equal(r.body.delta, 7.5);
    assert.equal((await call('POST', `/mess/items/${rice._id}/count`, { countedQty: -1 })).status, 400);
  });
  await step('POST /mess/consumption: negative rejected, valid works', async () => {
    assert.equal((await call('POST', '/mess/consumption', { mealType: 'LUNCH', itemsUsed: [{ item: rice._id, qtyUsed: -50 }] })).status, 400);
    assert.equal((await call('POST', '/mess/consumption', { mealType: 'LUNCH', itemsUsed: [{ item: rice._id, qtyUsed: 0.5 }] })).status, 201);
  });
  await step('distributions: fractional qty allowed, race-safe, never oversells', async () => {
    const it = await M('Item').create({ itemName: 'Marker', uom: 'Nos', quantityPurchased: 10, category: 'Stationary', addedBy: admin._id });
    const mk = (q) => call('POST', '/distributions', { item: it._id, quantityDistributed: q, dateOfDistribution: '2026-10-20', distributedToDepartment: 'CSE', authorisedBy: 'HOD' });
    assert.equal((await mk(0.5)).status, 201);
    const rs = await Promise.all(Array.from({ length: 8 }, () => mk(2)));
    assert.equal(rs.filter((r) => r.status === 201).length, 4);
    const final = await M('Item').findById(it._id);
    assert.ok(final.quantityRemaining >= 0 && final.quantityRemaining === 1.5, `remaining=${final.quantityRemaining}`);
    assert.equal((await mk(-1)).status, 400);
  });

  console.log('\nStaff, attendance, leave');
  const cook = await M('Staff').create({ name: 'Lakshmi', phone: '919777700001', role: 'cook', shiftStart: '00:00', shiftEnd: '23:59', graceMinutes: 0, language: 'te' });
  const cook2 = await M('Staff').create({ name: 'Raju', phone: '919777700002', role: 'cook', shiftStart: '00:00', shiftEnd: '23:59', graceMinutes: 0, weeklyOff: [0, 1, 2, 3, 4, 5, 6] });
  await step('no-show alert fires once, includes backup, then check-in resolves it', async () => {
    wa.outbox.length = 0;
    const r1 = await att.checkNoShows(); assert.deepEqual(r1, ['Lakshmi']);
    assert.equal((await att.checkNoShows()).length, 0);
    const msg = wa.outbox.find((m) => m.body.includes('No-show'));
    assert.ok(msg && msg.body.includes('Raju'), 'backup should list Raju');
    assert.equal(await M('Alert').countDocuments({ source: 'staff', status: 'active' }), 1);
    await handleMessage({ id: 'm1', from: '919777700001', type: 'text', text: { body: 'IN' } });
    assert.equal((await M('Attendance').findOne({ staff: cook._id })).status.match(/present|late/)?.length, 1);
    assert.equal(await M('Alert').countDocuments({ source: 'staff', status: 'active' }), 0);
    assert.ok(wa.outbox.some((m) => m.to === '919777700001' && m.body.includes('హాజరు')), 'Telugu reply');
  });
  await step('leave request via WhatsApp, approve via API creates leave attendance and notifies staff', async () => {
    wa.outbox.length = 0;
    await handleMessage({ id: 'm2', from: '919777700001', type: 'text', text: { body: 'leave 2026-12-01 to 2026-12-02 wedding' } });
    const lr = await M('LeaveRequest').findOne();
    assert.equal(lr.fromDate, '2026-12-01'); assert.equal(lr.toDate, '2026-12-02'); assert.equal(lr.reason, 'wedding');
    const r = await call('POST', `/staff/leaves/${lr._id}/decide`, { decision: 'approved' });
    assert.equal(r.status, 200);
    assert.equal(await M('Attendance').countDocuments({ status: 'leave' }), 2);
    assert.equal((await call('POST', `/staff/leaves/${lr._id}/decide`, { decision: 'rejected' })).status, 409);
  });

  console.log('\nWhatsApp usage logging');
  await step('"used rice 1kg, oil 500ml" logs usage, replies with stock, UNDO restores it', async () => {
    wa.outbox.length = 0;
    const before = { rice: (await M('MessItem').findById(rice._id)).quantity, oil: (await M('MessItem').findById(oil._id)).quantity };
    await handleMessage({ id: 'm3', from: '919777700001', type: 'text', text: { body: 'used rice 1kg, oil 500ml' } });
    const after = { rice: (await M('MessItem').findById(rice._id)).quantity, oil: (await M('MessItem').findById(oil._id)).quantity };
    assert.equal(after.rice, before.rice - 1); assert.equal(after.oil, before.oil - 0.5);
    assert.ok(wa.outbox.at(-1).body.includes('Rice 1 Kg'));
    await handleMessage({ id: 'm4', from: '919777700001', type: 'text', text: { body: 'undo' } });
    assert.equal((await M('MessItem').findById(rice._id)).quantity, before.rice);
    assert.equal((await M('MessItem').findById(oil._id)).quantity, before.oil);
  });
  await step('unknown item / too much / bad unit logs NOTHING and explains', async () => {
    const before = await M('MessItem').find().lean();
    await handleMessage({ id: 'm5', from: '919777700001', type: 'text', text: { body: 'rice 1kg, paneer 2kg' } });
    await handleMessage({ id: 'm6', from: '919777700001', type: 'text', text: { body: 'rice 500 kg' } });
    await handleMessage({ id: 'm7', from: '919777700001', type: 'text', text: { body: 'rice 2 bags' } });
    const after = await M('MessItem').find().lean();
    assert.deepEqual(after.map((i) => i.quantity), before.map((i) => i.quantity));
    assert.ok(wa.outbox.slice(-3).every((m) => m.body.includes('ఏదీ నమోదు కాలేదు')));
  });
  await step('stock query, unregistered number, urgent message, normal chatter', async () => {
    wa.outbox.length = 0;
    await handleMessage({ id: 'm8', from: '919777700001', type: 'text', text: { body: 'stock rice' } });
    assert.ok(/Rice: [\d.]+ Kg in stock/.test(wa.outbox.at(-1).body));
    await handleMessage({ id: 'm9', from: '919123456789', type: 'text', text: { body: 'hello' } });
    assert.ok(wa.outbox.at(-1).body.includes('not registered'));
    await handleMessage({ id: 'm10', from: '919777700001', type: 'text', text: { body: 'URGENT gas leak in kitchen' } });
    assert.ok(wa.outbox.some((m) => m.to === '919999900000' && m.body.includes('URGENT')));
    assert.equal(await M('InboxMessage').countDocuments({ urgent: true }), 1);
    await handleMessage({ id: 'm11', from: '919777700001', type: 'text', text: { body: 'running late with veggies delivery' } });
    assert.ok(await M('InboxMessage').exists({ body: /veggies/ }));
    const n = await M('InboxMessage').countDocuments();
    await handleMessage({ id: 'm11', from: '919777700001', type: 'text', text: { body: 'running late with veggies delivery' } }); // duplicate delivery from Meta
    assert.equal(await M('InboxMessage').countDocuments(), n);
  });

  console.log('\nForecast, orders, alerts, digest');
  const day = (d) => ({ dayOfWeek: d, meals: { lunch: { name: 'Rice meal', ingredients: [{ itemName: 'rice', perStudentQtyGrams: 200 }, { itemName: 'Milk', perStudentQtyGrams: 100 }, { itemName: 'paneer', perStudentQtyGrams: 50 }] } } });
  await M('MessMenu').create(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day));
  await M('MessServedLog').create({ mealType: 'LUNCH', itemsNames: 'x', boysHostel: 150, girlsHostel: 50 });
  await step('forecast uses real headcount, fuzzy names, flags unmatched', async () => {
    const f = await buildForecast({ days: 1 });
    assert.equal(f.headcount.lunch, 200);
    const by = Object.fromEntries(f.results.map((r) => [r.name, r]));
    assert.equal(by.Milk.required, 20); assert.equal(by.Milk.shortage, 20 - 2);
    assert.equal(f.unmatched[0].name, 'paneer');
  });
  let order;
  await step('draft orders per supplier; approve sends WhatsApp; vendor YES confirms; receive adds stock + purchase', async () => {
    wa.outbox.length = 0;
    const d = await orders.draftOrdersFromForecast({ days: 1 });
    assert.equal(d.created.length, 1); order = d.created[0];
    assert.deepEqual(order.lines.map((l) => l.name).sort(), ['Milk', 'Rice']);
    assert.equal((await orders.draftOrdersFromForecast({ days: 1 })).created.length, 0, 'no duplicate drafts');
    await handleMessage({ id: 'm12', from: '919999900000', type: 'text', text: { body: `approve ${order.code}` } });
    assert.equal((await M('SupplierOrder').findById(order._id)).status, 'sent');
    assert.ok(wa.outbox.some((m) => m.to === '919888800001' && m.body.includes(order.code)));
    await handleMessage({ id: 'm13', from: '919888800001', type: 'text', text: { body: 'Yes ok will deliver' } });
    assert.equal((await M('SupplierOrder').findById(order._id)).status, 'confirmed');
    const milkBefore = (await M('MessItem').findById(milk._id)).quantity;
    const done = await orders.receiveOrder(order._id, [{ item: milk._id, qtyReceived: 10 }]);
    assert.equal(done.status, 'confirmed', 'partial receipt keeps order open');
    assert.equal((await M('MessItem').findById(milk._id)).quantity, milkBefore + 10);
    assert.equal(await M('MessPurchase').countDocuments({ particulars: `Order ${order.code}` }), 2); // milk (partial) + rice (unlisted lines default to full)
  });
  await step('stock check raises one alert per item, dedupes, auto-resolves after restock', async () => {
    wa.outbox.length = 0;
    const r1 = await runStockCheck();
    assert.ok(r1.active >= 1);
    const active1 = await M('Alert').countDocuments({ status: 'active', source: 'mess' });
    const r2 = await runStockCheck();
    assert.equal(r2.fresh, 0, 'second run creates nothing new');
    assert.equal(await M('Alert').countDocuments({ status: 'active', source: 'mess' }), active1);
    await M('MessItem').updateMany({}, { $set: { quantity: 500 } });
    await runStockCheck();
    assert.equal(await M('Alert').countDocuments({ status: 'active', source: 'mess' }), 0);
  });
  await step('digest builds and renders', async () => {
    const d = await buildDigestData(); const t = digestText(d);
    assert.ok(t.includes('Daily summary') && t.includes('Staff (yesterday)'));
    console.log('\n' + t.split('\n').map((l) => '      | ' + l).join('\n') + '\n');
  });
  await step('tick() is idempotent: digest sent once per day', async () => {
    wa.outbox.length = 0;
    const a = await tick(); const b = await tick();
    assert.ok(a.some((x) => x === 'daily digest'), JSON.stringify(a));
    assert.ok(!b.includes('daily digest'));
  });
  await step('GET /ops/stock-status and /orders/suggest respond', async () => {
    assert.equal((await call('GET', '/ops/stock-status')).status, 200);
    assert.equal((await call('GET', '/orders/suggest?days=1')).status, 200);
    const t = await call('GET', '/ops/today'); assert.equal(t.status, 200);
  });

  console.log('\nOffline re-sends and order lists from kitchen staff');
  await Promise.all([M('MessConsumption').init(), M('SupplierOrder').init()]);
  const kitchenUser = await User.create({ name: 'Lakshmi', email: 'c@x.com', password: 'Passw0rd!Passw0rd', role: 'mess_staff' });
  const cookToken = jwt.sign({ id: kitchenUser._id }, process.env.JWT_SECRET);
  const asCook = async (method, path, body) => { const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cookToken}` }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
  await step('kitchen staff cannot change the stock catalog; the mess manager can; kitchen staff can still count', async () => {
    const boss = await User.create({ name: 'Mess Manager', email: 'mm@x.com', password: 'Passw0rd!Passw0rd', role: 'mess' });
    const bossToken = jwt.sign({ id: boss._id }, process.env.JWT_SECRET);
    const tryAs = async (tok, method, path, body) => (await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` }, body: body && JSON.stringify(body) })).status;
    const item = await M('MessItem').create({ name: 'Catalog Test', category: 'OTHER', uom: 'Kg', quantity: 5 });
    assert.equal(await tryAs(cookToken, 'POST', '/mess/items', { name: 'Cook Item', category: 'OTHER', uom: 'Kg' }), 403);
    assert.equal(await tryAs(cookToken, 'PUT', `/mess/items/${item._id}`, { name: 'Changed' }), 403);
    assert.equal(await tryAs(bossToken, 'POST', '/mess/items', { name: 'Boss Item', category: 'OTHER', uom: 'Kg' }), 201);
    assert.equal(await tryAs(bossToken, 'PUT', `/mess/items/${item._id}`, { name: 'Catalog Test 2' }), 200);
    assert.equal(await tryAs(cookToken, 'GET', '/mess/items'), 200);
    assert.equal(await tryAs(cookToken, 'POST', `/mess/items/${item._id}/count`, { countedQty: 4 }), 200);
    await M('MessItem').deleteMany({ name: { $in: ['Catalog Test 2', 'Boss Item'] } });
  });
  const shop = await M('Vendor').create({ name: 'Sri Dairy', phone: '919888800077' });
  const curd = await M('MessItem').create({ name: 'Curd', category: 'DAIRY', uom: 'Kg', quantity: 50, vendor: shop._id });
  const paneer = await M('MessItem').create({ name: 'Paneer', category: 'DAIRY', uom: 'Kg', quantity: 0 });
  const stockOf = async (i) => (await M('MessItem').findById(i._id)).quantity;

  await step('usage re-sent with the same id is counted once, one after another and at the same moment', async () => {
    const entry = { mealType: 'LUNCH', itemsUsed: [{ item: curd._id, qtyUsed: 5 }], clientId: 'entry-aaaa-1' };
    const a = await asCook('POST', '/mess/consumption', entry); const b = await asCook('POST', '/mess/consumption', entry);
    assert.equal(a.status, 201); assert.equal(b.status, 201); assert.equal(a.body._id, b.body._id);
    assert.equal(await stockOf(curd), 45);
    const big = { ...entry, itemsUsed: [{ item: curd._id, qtyUsed: 30 }], clientId: 'entry-aaaa-2' }; // a second copy would not even fit in stock
    const rs = await Promise.all(Array.from({ length: 6 }, () => asCook('POST', '/mess/consumption', big)));
    assert.equal(await stockOf(curd), 15, 'stock went down once');
    assert.equal(await M('MessConsumption').countDocuments({ clientKey: `${kitchenUser._id}:entry-aaaa-2` }), 1);
    assert.ok(rs.some((r) => r.status === 201));
  });
  await step('entries without an id still work and are separate', async () => {
    const e = { mealType: 'LUNCH', itemsUsed: [{ item: curd._id, qtyUsed: 1 }] };
    await asCook('POST', '/mess/consumption', e); await asCook('POST', '/mess/consumption', e);
    assert.equal(await stockOf(curd), 13);
  });
  let reqs;
  await step('staff list becomes one waiting order per supplier for tomorrow; manager is told at once; supplier is not', async () => {
    wa.outbox.length = 0;
    const list = { lines: [{ item: milk._id, qty: 50 }, { item: curd._id, qty: 20 }, { item: paneer._id, qty: 4 }], clientId: 'order-bbbb-1' };
    const r = await asCook('POST', '/orders/request', list);
    assert.equal(r.status, 201, JSON.stringify(r.body)); reqs = r.body; assert.equal(reqs.length, 3);
    assert.ok(reqs.every((o) => o.status === 'pending_approval' && o.requestedBy === 'Lakshmi' && o.neededFor === require('../services/time').addDays(todayStr(), 1)));
    const again = await asCook('POST', '/orders/request', list);
    assert.deepEqual(again.body.map((o) => o._id), reqs.map((o) => o._id), 're-send creates nothing new');
    await new Promise((ok) => setTimeout(ok, 100));
    assert.equal(wa.outbox.length, 1); assert.equal(wa.outbox[0].to, process.env.MANAGER_PHONE); assert.match(wa.outbox[0].body, /Curd: 20 Kg/);
  });
  await step('staff cannot approve or edit; bad lists are refused', async () => {
    assert.equal((await asCook('POST', `/orders/${reqs[0]._id}/approve`)).status, 403);
    assert.equal((await asCook('PUT', `/orders/${reqs[0]._id}`, { lines: [] })).status, 403);
    assert.equal((await asCook('POST', '/orders/request', { lines: [] })).status, 400);
    assert.equal((await asCook('POST', '/orders/request', { lines: [{ item: milk._id, qty: -1 }] })).status, 400);
    assert.equal((await asCook('POST', '/orders/request', { lines: [{ item: milk._id, qty: 1 }], neededFor: '2020-01-01' })).status, 400);
    assert.equal((await asCook('POST', '/orders/request', { lines: [{ item: milk._id, qty: 1 }], neededFor: { $gt: '' } })).status, 400);
  });
  await step('manager corrects the quantity, approves, and the supplier gets the corrected list with the delivery day', async () => {
    const o = reqs.find((x) => x.vendor === String(shop._id));
    const u = await call('PUT', `/orders/${o._id}`, { lines: [{ item: curd._id, qty: 25 }] }); assert.equal(u.status, 200, JSON.stringify(u.body));
    wa.outbox.length = 0;
    assert.equal((await call('POST', `/orders/${o._id}/approve`)).status, 200);
    assert.equal(wa.outbox[0].to, '919888800077'); assert.match(wa.outbox[0].body, /Curd: 25 Kg/); assert.match(wa.outbox[0].body, /Delivery: \*\w+day \d\d-\d\d-\d{4}\*/);
    assert.equal((await call('PUT', `/orders/${o._id}`, { lines: [{ item: curd._id, qty: 1 }] })).status, 409, 'sent orders are locked');
  });
  await step('item without a supplier: cannot be sent until one is chosen; manual send records without messaging', async () => {
    const o = reqs.find((x) => !x.vendor);
    assert.match((await call('POST', `/orders/${o._id}/approve`)).body.message, /supplier/);
    assert.equal((await call('PUT', `/orders/${o._id}`, { vendorId: shop._id })).status, 200);
    const shown = (await call('GET', '/orders?status=pending_approval')).body.find((x) => x._id === o._id);
    assert.match(shown.message, /Paneer: 4 Kg/);
    wa.outbox.length = 0;
    const r = await call('POST', `/orders/${o._id}/approve`, { manual: true });
    assert.equal(r.status, 200); assert.equal(r.body.status, 'sent'); assert.equal(wa.outbox.length, 0);
  });

  srv.close(); await mongoose.disconnect();
  console.log(`\n${passed} checks passed${process.exitCode ? ', SOME FAILED' : ''}`);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
