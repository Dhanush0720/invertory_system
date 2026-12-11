const test = require('node:test');
const assert = require('node:assert');
const { matchItem, convertQty, singular } = require('../services/matcher');
const { parseUsageText } = require('../services/parser');

const items = [
  { _id: 1, name: 'Rice', nameTelugu: 'బియ్యం', uom: 'Kg' },
  { _id: 2, name: 'Tomato', uom: 'Kg', aliases: ['tamata'] },
  { _id: 3, name: 'Sunflower Oil', uom: 'Litre', aliases: ['oil'] },
  { _id: 4, name: 'Toor Dal', uom: 'Kg' },
  { _id: 5, name: 'Moong Dal', uom: 'Kg' },
  { _id: 6, name: 'Salt', uom: 'Pack' }
];

test('plurals and typos match', () => {
  assert.equal(matchItem('Tomatoes', items).item._id, 2);
  assert.equal(matchItem('tomatto', items).item._id, 2);
  assert.equal(matchItem('RICE', items).item._id, 1);
  assert.equal(matchItem('బియ్యం', items).item._id, 1);
  assert.equal(matchItem('oil', items).item._id, 3);
  assert.equal(matchItem('tamata', items).item._id, 2);
});
test('ambiguous and unknown', () => {
  assert.ok(matchItem('dal', items).ambiguous.length === 2);
  assert.equal(matchItem('toor dal', items).item._id, 4);
  assert.equal(matchItem('cheese', items), null);
});
test('singular', () => { assert.equal(singular('potatoes'), 'potato'); assert.equal(singular('chillies'), 'chilly'); assert.equal(singular('rice'), 'rice'); });
test('unit conversion', () => {
  assert.deepEqual(convertQty(500, 'g', 'Kg'), { ok: true, qty: 0.5 });
  assert.deepEqual(convertQty(250, 'ml', 'Litre'), { ok: true, qty: 0.25 });
  assert.equal(convertQty(2, 'bag', 'Kg').ok, false);
  assert.deepEqual(convertQty(3, '', 'Pack'), { ok: true, qty: 3 });
});
test('parse usage text', () => {
  const r = parseUsageText('used rice 40kg, oil 5 L, 2 packs salt, 500 g tomato');
  assert.equal(r.problems.length, 0);
  assert.deepEqual(r.entries.map((e) => [e.name, e.qty, e.unit]), [['rice', 40, 'kg'], ['oil', 5, 'l'], ['salt', 2, 'pack'], ['tomato', 500, 'g']]);
});
test('parse meal, telugu units/digits, fractions, junk', () => {
  const r = parseUsageText('lunch: rice ౪౦ కిలో, dal 1/2 kg, hello');
  assert.equal(r.mealType, 'LUNCH');
  assert.deepEqual(r.entries.map((e) => [e.name, e.qty, e.unit]), [['rice', 40, 'kg'], ['dal', 0.5, 'kg']]);
  assert.equal(r.problems.length, 1);
  assert.equal(parseUsageText('rice -5kg').entries.length, 0);
  assert.equal(parseUsageText('rice 0 kg').problems.length, 1);
});

const { computeForecast } = require('../services/forecast');
test('forecast: fuzzy match, units, on-order, unmatched', () => {
  const fitems = [
    { _id: 'a', name: 'Rice', uom: 'Kg', quantity: 30, costPerUnit: 50 },
    { _id: 'b', name: 'Tomato', uom: 'Kg', quantity: 0 },
    { _id: 'c', name: 'Salt', uom: 'Pack', quantity: 1, unitWeightKg: 1 },
    { _id: 'd', name: 'Ghee', uom: 'Pack', quantity: 0 }
  ];
  const menuByDay = { Tuesday: { meals: { lunch: { ingredients: [
    { itemName: 'rice', perStudentQtyGrams: 150 }, { itemName: 'Tomatoes', perStudentQtyGrams: 20 },
    { itemName: 'salt', perStudentQtyGrams: 10 }, { itemName: 'ghee', perStudentQtyGrams: 5 }, { itemName: 'paneer', perStudentQtyGrams: 50 }
  ] } } } };
  const r = computeForecast({ items: fitems, menuByDay, headcount: { lunch: 100 }, dates: ['2026-10-27'], onOrder: new Map([['a', 5]]) });
  const by = Object.fromEntries(r.results.map((x) => [x.name, x]));
  assert.equal(by.Rice.required, 15);   assert.equal(by.Rice.shortage, 0);     // 30 in stock covers 15
  assert.equal(by.Tomato.required, 2);  assert.equal(by.Tomato.shortage, 2);   // "Tomatoes" matched
  assert.equal(by.Salt.required, 1);    assert.equal(by.Salt.shortage, 0);     // 1 pack of 1 kg
  assert.equal(by.Ghee.shortage, null); assert.ok(by.Ghee.warning);            // needs kg-per-pack
  assert.equal(r.unmatched.length, 1);  assert.equal(r.unmatched[0].name, 'paneer');
});

const { parseLeaveText } = require('../services/attendance');
test('leave text parsing', () => {
  assert.deepEqual(parseLeaveText('leave 28/10 to 30/10 fever', '2026-10-27'), { from: '2026-10-28', to: '2026-10-30', reason: 'fever' });
  assert.deepEqual(parseLeaveText('leave tomorrow family function', '2026-10-27'), { from: '2026-10-28', to: '2026-10-28', reason: 'family function' });
  assert.deepEqual(parseLeaveText('leave', '2026-10-27'), { from: '2026-10-28', to: '2026-10-28', reason: 'Not given' });
  assert.deepEqual(parseLeaveText('leave 2026-11-02', '2026-10-27').from, '2026-11-02');
  assert.equal(parseLeaveText('సెలవు రేపు', '2026-10-27').from, '2026-10-28');
});

// ── spoken Telugu (Quick Entry voice) ──
const { wordsToDigits } = require('../services/spokenNumbers');
test('Telugu number words become digits', () => {
  assert.equal(wordsToDigits('బియ్యం నలభై కిలోలు'), 'బియ్యం 40 కిలోలు');
  assert.equal(wordsToDigits('బియ్యం ఇరవై ఐదు కిలోలు'), 'బియ్యం 25 కిలోలు');
  assert.equal(wordsToDigits('రెండు వందల యాభై గ్రాములు'), '250 గ్రాములు');
  assert.equal(wordsToDigits('నూనె రెండున్నర లీటర్లు'), 'నూనె 2.5 లీటర్లు');
  assert.equal(wordsToDigits('ఉప్పు అరకిలో'), 'ఉప్పు 0.5 కిలో');
  assert.equal(wordsToDigits('ఉప్పు అర కిలో'), 'ఉప్పు 0.5 కిలో');
  assert.equal(wordsToDigits('పావు కిలో పసుపు'), '0.25 కిలో పసుపు');
  assert.equal(wordsToDigits('rice forty five kg'), 'rice 45 kg');
  assert.equal(wordsToDigits('rice 40kg'), 'rice 40kg');
});
test('spoken Telugu usage without commas parses into lines', () => {
  const r = parseUsageText('ఈరోజు మధ్యాహ్నం బియ్యం నలభై కిలోలు నూనె ఐదు లీటర్లు వాడాము');
  assert.equal(r.mealType, 'LUNCH');
  assert.deepEqual(r.entries.map((e) => [e.name, e.qty, e.unit]), [['బియ్యం', 40, 'kg'], ['నూనె', 5, 'l']]);
  assert.equal(r.problems.length, 0);
  const r2 = parseUsageText('బియ్యం అర కిలో మరియు టమాటా పది కిలోలు');
  assert.deepEqual(r2.entries.map((e) => [e.name, e.qty, e.unit]), [['బియ్యం', 0.5, 'kg'], ['టమాటా', 10, 'kg']]);
  const r3 = parseUsageText('40 kg rice 5 l oil');
  assert.deepEqual(r3.entries.map((e) => [e.name, e.qty, e.unit]), [['rice', 40, 'kg'], ['oil', 5, 'l']]);
  assert.deepEqual(parseUsageText('rice 40kg, oil 5L').entries.map((e) => e.qty), [40, 5]);
});
