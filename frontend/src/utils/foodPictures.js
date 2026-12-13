// Pictures for staff who recognise food, not words. First match wins; otherwise the category picture is used.
const BY_NAME = [
  [/butter\s*milk|majjiga/i, '🥤'], [/milk|paal/i, '🥛'], [/curd|yogh?urt|dahi|perugu/i, '🥣'], [/butter/i, '🧈'], [/paneer|cheese/i, '🧀'],
  [/ghee|oil/i, '🫙'], [/egg/i, '🥚'], [/ice\s*cream/i, '🍨'], [/rice/i, '🍚'], [/bread/i, '🍞'], [/onion/i, '🧅'], [/tomato/i, '🍅'],
  [/potato/i, '🥔'], [/carrot/i, '🥕'], [/garlic/i, '🧄'], [/brinjal|eggplant/i, '🍆'], [/cucumber/i, '🥒'], [/chill?i|mirchi/i, '🌶️'],
  [/banana/i, '🍌'], [/apple/i, '🍎'], [/lemon/i, '🍋'], [/chicken/i, '🍗'], [/fish/i, '🐟'], [/mutton|meat/i, '🥩'], [/salt/i, '🧂'], [/tea|coffee/i, '☕']
];
export const CATEGORY_EMOJI = { GROCERY: '🌾', VEGETABLE: '🥬', DAIRY: '🥛', MEAT: '🍗', SPICE: '🌶️', FRUIT: '🍌', OTHER: '📦' };
export const pictureOf = (i) => BY_NAME.find(([re]) => re.test(i.name || ''))?.[1] || CATEGORY_EMOJI[i.category] || '📦';
