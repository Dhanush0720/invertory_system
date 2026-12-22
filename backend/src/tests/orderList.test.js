const test = require('node:test');
const assert = require('node:assert');
const { fromOpenWA } = require('../services/openwaInbound');

// Stubs: no database or Gemini. The stock list is fixed, and requestOrder only records what it was asked.
const MessItem = require('../models/MessItem');
const orders = require('../services/orders');
const parser = require('../services/parser');
const mk = (name, nameTelugu, category, uom) => ({ _id: name.toLowerCase(), name, nameTelugu, aliases: [], category, uom, quantity: 0 });
const ITEMS = [
  mk('Tomato', 'టమాటా', 'VEGETABLE', 'Kg'), mk('Onion', 'ఉల్లిపాయలు', 'VEGETABLE', 'Kg'),
  mk('Milk', 'పాలు', 'DAIRY', 'Litre'), mk('Curd', 'పెరుగు', 'DAIRY', 'Kg'), mk('Rice', 'బియ్యం', 'GROCERY', 'Kg')
];
MessItem.find = async () => ITEMS;
let calls = [];
orders.requestOrder = async (args) => { calls.push(args); return [{ neededFor: '2026-12-23' }]; };
let aiResult = null; let aiArgs = null;
parser.parseUsageWithStock = async (args) => { aiArgs = args; return aiResult; };
const { handleOrderList, orderText } = require('../services/orderList'); // after the stubs: it keeps references

test.beforeEach(() => { calls = []; aiResult = null; aiArgs = null; delete process.env.GEMINI_API_KEY; });

test('orderText: only messages that start with ORDER / ఆర్డర్ are order lists', () => {
  assert.equal(orderText('ORDER tomato 10kg'), 'tomato 10kg');
  assert.equal(orderText('order: milk 20L'), 'milk 20L');
  assert.equal(orderText('ఆర్డర్ టమాటా 10 కిలోలు'), 'టమాటా 10 కిలోలు');
  assert.equal(orderText('ORDER'), '');
  assert.equal(orderText('ordered tomato'), null);
  assert.equal(orderText('rice 40kg'), null);
});

test('typed English list: vegetables and dairy ordered, groceries pointed out', async () => {
  const r = await handleOrderList({ who: 'Lakshmi', text: 'tomato 10kg, milk 20L, rice 5kg', msgId: 'openwa:abc' });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].lines, [{ item: 'tomato', qty: 10 }, { item: 'milk', qty: 20 }]);
  assert.equal(calls[0].clientKey, 'wa:openwa:abc');
  assert.equal(calls[0].user.name, 'Lakshmi');
  assert.match(calls[0].unread[0], /బియ్యం: only vegetables and dairy/);
  assert.match(r, /sent to the manager/);
  assert.match(r, /టమాటా: 10 Kg/);
  assert.match(r, /Not ordered/);
});

test('typed Telugu list with Telugu units and grams, reply in Telugu', async () => {
  const r = await handleOrderList({ who: 'Lakshmi', lang: 'te', text: 'టమాటా 10 కిలోలు, పాలు 20 లీటర్లు, పెరుగు 500 గ్రాములు' });
  assert.deepEqual(calls[0].lines, [{ item: 'tomato', qty: 10 }, { item: 'milk', qty: 20 }, { item: 'curd', qty: 0.5 }]);
  assert.match(r, /మేనేజర్‌కు పంపబడింది/);
});

test('nothing orderable: no order, and the reply says how to send it', async () => {
  const r = await handleOrderList({ who: 'Lakshmi', text: 'rice 5kg' });
  assert.equal(calls.length, 0);
  assert.match(r, /Nothing was ordered/);
});

test('photo: needs the reader and the picture itself', async () => {
  assert.match(await handleOrderList({ who: 'L', image: { data: 'aGk=' } }), /cannot be read right now/);
  process.env.GEMINI_API_KEY = 'test';
  assert.match(await handleOrderList({ who: 'L', image: {} }), /too large/);
  aiResult = null; // reader failed
  assert.match(await handleOrderList({ who: 'L', image: { data: 'aGk=' } }), /could not read that photo/);
  assert.equal(calls.length, 0);
});

test('photo of a Telugu list: read with the stock list, ordered, unclear lines passed to the manager', async () => {
  process.env.GEMINI_API_KEY = 'test';
  aiResult = { transcript: 'టమాటా 10 కి\nపాలు 20 లీ\nబియ్యం 5 కి\nకొత్తిమీర', lines: [
    { item: 'tomato', qtyUsed: 10 }, { item: 'milk', qtyUsed: 20 }, { item: 'rice', qtyUsed: 5 }, { item: 'tomato', qtyUsed: 2 }
  ], problems: ['కొత్తిమీర (no amount)'] };
  const r = await handleOrderList({ who: 'Lakshmi', lang: 'te', image: { data: Buffer.from('jpeg').toString('base64'), mime_type: 'image/jpeg' }, msgId: 'openwa:p1' });
  assert.equal(aiArgs.forOrder, true);
  assert.equal(aiArgs.mime, 'image/jpeg');
  assert.equal(aiArgs.image.toString(), 'jpeg');
  assert.deepEqual(calls[0].lines, [{ item: 'tomato', qty: 12 }, { item: 'milk', qty: 20 }]); // tomato twice -> added up
  assert.equal(calls[0].via, 'a photo on WhatsApp');
  assert.deepEqual(calls[0].unread.length, 2); // the no-amount line and the grocery
  assert.match(r, /టమాటా: 12 Kg/);
});

test('OpenWA photo delivery becomes an image message with inline data and caption', () => {
  const d = { event: 'message.received', sessionId: 'S', data: { id: 'x1', from: '919876543210@c.us', type: 'image', body: 'tomorrow', media: { mimetype: 'image/jpeg', data: 'AAAA' } } };
  assert.deepEqual(fromOpenWA(d, 'S').msg, { id: 'openwa:x1', from: '919876543210', type: 'image', image: { data: 'AAAA', mime_type: 'image/jpeg', caption: 'tomorrow' } });
  d.data.media = { omitted: true, sizeBytes: 3000000 };
  assert.deepEqual(fromOpenWA(d, 'S').msg.image, { caption: 'tomorrow' });
});
