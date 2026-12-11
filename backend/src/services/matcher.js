// Fuzzy item matching + unit conversion. Pure functions, no DB access, unit-tested.
const norm = (s) => String(s || '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

const singular = (s) => {
  if (s.length > 4 && s.endsWith('ies')) return s.slice(0, -3) + 'y';
  if (s.length > 4 && s.endsWith('oes')) return s.slice(0, -2);
  if (s.length > 3 && s.endsWith('es') && /(ch|sh|x|ss)es$/.test(s)) return s.slice(0, -2);
  if (s.length > 3 && s.endsWith('s') && !s.endsWith('ss')) return s.slice(0, -1);
  return s;
};

function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

const keysFor = (item) => [item.name, item.nameTelugu, ...(item.aliases || [])].map(norm).filter(Boolean);

function scoreKey(q, key) {
  if (q === key) return 1;
  const qs = singular(q), ks = singular(key);
  if (qs === ks) return 0.95;
  const qw = qs.split(' '), kw = ks.split(' ');
  if (key.length >= 3 && qw.includes(ks)) return 0.85;                  // "toor dal" contains "dal"
  if (q.length >= 3 && kw.includes(qs)) return 0.8;                     // "dal" is a word of "toor dal"
  const d = levenshtein(qs, ks);
  if (qs.length >= 4 && d <= (qs.length >= 8 ? 2 : 1)) return 0.7;      // typos: "tomatto"
  return 0;
}

/** Returns { item, score } | { ambiguous: [items] } | null */
function matchItem(query, items) {
  const q = norm(query);
  if (!q) return null;
  let best = 0; let winners = [];
  for (const item of items) {
    const s = Math.max(0, ...keysFor(item).map((k) => scoreKey(q, k)));
    if (s > best + 1e-9) { best = s; winners = [item]; } else if (s > 0 && Math.abs(s - best) < 1e-9) winners.push(item);
  }
  if (!winners.length) return null;
  if (winners.length > 1) return { ambiguous: winners, score: best };
  return { item: winners[0], score: best };
}

// ── units ──
const UNIT_WORDS = {
  kg: ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms', 'కిలో', 'కిలోలు', 'కిలోల', 'కేజీ', 'కేజీలు', 'కేజీల', 'కిలోగ్రాము', 'కిలోగ్రాములు'],
  g: ['g', 'gm', 'gms', 'gram', 'grams', 'గ్రా', 'గ్రాము', 'గ్రాములు', 'గ్రాముల'],
  l: ['l', 'lt', 'ltr', 'ltrs', 'litre', 'litres', 'liter', 'liters', 'లీటర్', 'లీటరు', 'లీటర్లు', 'లీటర్ల'],
  ml: ['ml', 'mls', 'ఎంఎల్', 'మిల్లీలీటర్', 'మిల్లీలీటర్లు'],
  pack: ['pack', 'packs', 'packet', 'packets', 'ప్యాకెట్', 'ప్యాకెట్లు', 'పాకెట్', 'పాకెట్లు', 'ప్యాక్'],
  bag: ['bag', 'bags', 'బస్తా', 'బస్తాలు', 'సంచి', 'సంచులు', 'బ్యాగ్', 'బ్యాగులు'],
  nos: ['nos', 'no', 'pcs', 'pc', 'piece', 'pieces', 'number', 'numbers', 'ముక్కలు', 'కాయలు', 'కాయ']
};
const UNIT_LOOKUP = Object.fromEntries(Object.entries(UNIT_WORDS).flatMap(([k, v]) => v.map((w) => [norm(w), k])));
const unitOf = (word) => UNIT_LOOKUP[norm(word)] || null;
const UOM_FAMILY = { Kg: 'kg', Litre: 'l', Pack: 'pack', Bag: 'bag', Nos: 'nos' };

/** Convert a quantity typed with `unit` into the item's own unit of measure. */
function convertQty(qty, unit, itemUom) {
  if (!unit) return { ok: true, qty };
  const target = UOM_FAMILY[itemUom];
  if (unit === target) return { ok: true, qty };
  if (unit === 'g' && target === 'kg') return { ok: true, qty: qty / 1000 };
  if (unit === 'ml' && target === 'l') return { ok: true, qty: qty / 1000 };
  return { ok: false, error: `unit "${unit}" doesn't fit an item counted in ${itemUom}` };
}

module.exports = { norm, singular, levenshtein, matchItem, unitOf, convertQty, UOM_FAMILY };
