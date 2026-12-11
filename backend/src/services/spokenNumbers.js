// Turns spoken number words into digits so the usage parser can read speech-to-text output:
//   "బియ్యం నలభై కిలోలు"        -> "బియ్యం 40 కిలోలు"
//   "నూనె రెండున్నర లీటర్లు"     -> "నూనె 2.5 లీటర్లు"
//   "ఉప్పు అరకిలో"              -> "ఉప్పు 0.5 కిలో"
//   "rice forty five kg"        -> "rice 45 kg"
// Pure functions, no DB access, unit-tested.

const ONES = {
  // Telugu (common spoken spellings)
  'ఒకటి': 1, 'ఒక': 1, 'ఒక్క': 1, 'ఒక్కటి': 1, 'రెండు': 2, 'మూడు': 3, 'నాలుగు': 4, 'నాల్గు': 4, 'ఐదు': 5, 'అయిదు': 5,
  'ఆరు': 6, 'ఏడు': 7, 'ఎనిమిది': 8, 'తొమ్మిది': 9, 'పది': 10, 'పదకొండు': 11, 'పన్నెండు': 12, 'పదమూడు': 13,
  'పద్నాలుగు': 14, 'పదునాలుగు': 14, 'పదిహేను': 15, 'పదహేను': 15, 'పదహారు': 16, 'పదిహారు': 16, 'పదిహేడు': 17, 'పదహేడు': 17,
  'పద్దెనిమిది': 18, 'పదునెనిమిది': 18, 'పందొమ్మిది': 19,
  // English (en-IN speech sometimes spells small numbers out)
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19
};
const TENS = {
  'ఇరవై': 20, 'ఇరువై': 20, 'ముప్పై': 30, 'ముప్పది': 30, 'ముప్ఫై': 30, 'నలభై': 40, 'నలబై': 40, 'నలుబది': 40,
  'యాభై': 50, 'యాబై': 50, 'ఏభై': 50, 'అరవై': 60, 'అరువై': 60, 'డెబ్బై': 70, 'డెబ్భై': 70, 'ఎనభై': 80, 'ఎనబై': 80,
  'తొంభై': 90, 'తొంబై': 90,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90
};
const MULT = { 'వంద': 100, 'నూట': 100, 'నూటా': 100, 'వందలు': 100, 'వందల': 100, 'నూరు': 100, 'వెయ్యి': 1000, 'వేలు': 1000, 'వేల': 1000, hundred: 100, thousand: 1000 };
const FRACTIONS = { 'అర': 0.5, 'అరా': 0.5, 'పావు': 0.25, 'ముప్పావు': 0.75, half: 0.5, quarter: 0.25 };

// "రెండున్నర" = two and a half. Build "<n>న్నర" for 1..19 from the base word.
const HALVES = { 'ఒకటిన్నర': 1.5, 'ఒకటిన్నెర': 1.5 };
for (const [w, n] of Object.entries(ONES)) {
  if (!/[ఀ-౿]/.test(w) || n === 1) continue;
  HALVES[w.replace(/[ుి]$/, '') + 'ున్నర'] = n + 0.5;
  HALVES[w.replace(/[ుి]$/, '') + 'ిన్నర'] = n + 0.5;
}
HALVES['పదిన్నర'] = 10.5;

const valueOf = (w) => ONES[w] ?? TENS[w] ?? null;

// Unit words staff glue onto a fraction: "అరకిలో", "కిలోన్నర" (= 1.5 kg), "అరలీటరు".
const GLUED_UNITS = ['కిలోలు', 'కిలో', 'కేజీ', 'లీటర్లు', 'లీటరు', 'లీటర్', 'ప్యాకెట్'];
function unglue(word) {
  for (const u of GLUED_UNITS) {
    if (word === 'అర' + u || word === 'అరా' + u) return ['అర', ' ', u];
    if (word === 'పావు' + u) return ['పావు', ' ', u];
    if (word === u + 'న్నర' || word === u.replace(/[ుు]$/, '') + 'న్నర') return ['1.5', ' ', u];
  }
  return [word];
}

/** Replace number words in `text` with digits. Anything it does not recognise is left exactly as it was. */
function wordsToDigits(text) {
  const tokens = String(text || '').split(/(\s+|[,;.!?।]+)/u).flatMap((t) => (/\S/.test(t) && !/^[,;.!?।]+$/u.test(t) ? unglue(t) : [t]));
  const out = [];
  let total = 0; let current = 0; let inNumber = false; let lastSmall = 0; let held = '';
  const flush = () => {
    if (!inNumber) return;
    // drop the whitespace we held back between number words
    while (out.length && /^\s+$/.test(out[out.length - 1])) out.pop();
    if (out.length) out.push(' ');
    out.push(String(+(total + current).toFixed(3)), held);
    total = 0; current = 0; inNumber = false; lastSmall = 0; held = '';
  };
  for (const tok of tokens) {
    if (/^\s+$/.test(tok) || tok === '') { if (inNumber) held = tok ? ' ' : held; else out.push(tok); continue; }
    const w = tok.toLowerCase();
    if (w === 'and' && inNumber) continue; // "two hundred and fifty"
    const n = valueOf(w);
    if (n !== null) {
      // "ఇరవై ఐదు" = 25, but "ఐదు ఆరు" is two numbers, not 11
      const joins = inNumber && ((current % 100 === 0 && n < 100 && current + total > 0) || (lastSmall >= 20 && lastSmall % 10 === 0 && n < 10));
      if (inNumber && !joins) flush();
      current += n; lastSmall = n; inNumber = true; continue;
    }
    if (MULT[w]) {
      if (!inNumber) { current = 1; inNumber = true; }
      current = (current || 1) * MULT[w];
      if (MULT[w] === 1000) { total += current; current = 0; }
      lastSmall = 0; continue;
    }
    if (FRACTIONS[w] !== undefined || HALVES[w] !== undefined) {
      if (inNumber && current < 1 && total === 0) flush();
      if (inNumber && FRACTIONS[w] !== undefined) { current += FRACTIONS[w]; flush(); continue; } // "రెండు అర" = 2.5
      flush();
      current = FRACTIONS[w] ?? HALVES[w]; inNumber = true; flush(); continue;
    }
    flush();
    out.push(tok);
  }
  flush();
  return out.join('').replace(/[ \t]{2,}/g, ' ').trim();
}

module.exports = { wordsToDigits };
