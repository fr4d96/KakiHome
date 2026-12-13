/** Money and category display, taken from KakiBudget's app.js. */

const fmt = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const money = (value: number): string => fmt.format(value);
/** "RM 1,284.50" */
export const rm = (value: number): string => 'RM ' + fmt.format(value);

/** "1,284" and ".50" for the big number. */
export function splitMoney(value: number): { whole: string; cents: string } {
  const [whole, cents] = fmt.format(value).split('.');
  return { whole, cents: '.' + cents };
}

export const displayCategory = (name: string): string =>
  name === 'Grocery' ? 'Groceries' : name === 'Food ordering' ? 'Food & dining' : name === '家用' ? 'Household · 家用' : name;

export type CategoryStyle = { icon: string; color: string; bg: string; bar: string };

const PALETTE: CategoryStyle[] = [
  { icon: '🛒', color: '#77966b', bg: '#edf2e2', bar: '#75966b' },
  { icon: '🏠', color: '#ab9168', bg: '#f4ecdf', bar: '#ccb994' },
  { icon: '🍜', color: '#c58d63', bg: '#fbefe2', bar: '#e3bd98' },
  { icon: '⚡', color: '#ab9d59', bg: '#f4f0db', bar: '#c8c48c' },
  { icon: '🚗', color: '#76968e', bg: '#eaf1ed', bar: '#9dbbb0' },
  { icon: '📶', color: '#8b8eae', bg: '#eeedf5', bar: '#b5b5ce' },
  { icon: '🩺', color: '#ad8390', bg: '#f5eaef', bar: '#ceabb4' },
  { icon: '💧', color: '#7a9cab', bg: '#eaf2f4', bar: '#a5c4d0' },
  { icon: '🌿', color: '#8e9b6b', bg: '#f0f3e4', bar: '#b1bd8e' },
  { icon: '📱', color: '#8c97a4', bg: '#edf1f5', bar: '#bac5d0' },
  { icon: '📺', color: '#a18caa', bg: '#f1ecf4', bar: '#c4b2cc' },
  { icon: '🧩', color: '#9a9c8a', bg: '#f1f2eb', bar: '#c5c9b9' },
];

/** Styles for the extra picker categories (kept out of PALETTE: qrTone indexes into it). */
const EXTRA_STYLES: [RegExp, CategoryStyle][] = [
  [/insur/, { icon: '🛡️', color: '#7b8fa8', bg: '#eaeff5', bar: '#a8b9cc' }],
  [/loan|mortgage|instal/, { icon: '🏦', color: '#9a8a6a', bg: '#f3eee2', bar: '#c9bb9a' }],
  [/shopping|clothes|fashion/, { icon: '🛍️', color: '#b0809a', bg: '#f6eaf1', bar: '#d3b0c4' }],
  [/entertain|movie|cinema|game/, { icon: '🎬', color: '#9a86b4', bg: '#f0ebf6', bar: '#c3b4d6' }],
  [/personal care|beauty|salon|skincare/, { icon: '🧴', color: '#b08aa0', bg: '#f6ecf2', bar: '#d3b6c6' }],
  [/educat|school|tuition|course/, { icon: '📚', color: '#7d93b5', bg: '#eaeff7', bar: '#aabbd4' }],
  [/gift|donat/, { icon: '🎁', color: '#c07f7f', bg: '#fbeaea', bar: '#e3b5b5' }],
  [/\bpets?\b|\bdog\b|\bcat\b|vet\b/, { icon: '🐾', color: '#a58d6a', bg: '#f5eee2', bar: '#d0bd9d' }],
  [/travel|flight|hotel|holiday|trip/, { icon: '✈️', color: '#6f9bb0', bg: '#e6f2f7', bar: '#a0c4d4' }],
];

/** Same keyword rules as app.js `categoryStyle`, plus a few more for the extra categories. */
export function categoryStyle(name: string): CategoryStyle {
  const key = name.toLowerCase();
  for (const [re, style] of EXTRA_STYLES) if (re.test(key)) return style;
  if (/grocer|pasar|market/.test(key)) return PALETTE[0];
  if (/house|rent|home|家用/.test(key)) return PALETTE[1];
  if (/food|dining|coffee|restaurant/.test(key)) return PALETTE[2];
  if (/electric/.test(key)) return PALETTE[3];
  if (/transport|petrol|car|fuel/.test(key)) return PALETTE[4];
  if (/internet|unifi|wifi/.test(key)) return PALETTE[5];
  if (/medical|health|clinic/.test(key)) return PALETTE[6];
  if (/water|coway/.test(key)) return PALETTE[7];
  if (/supplement/.test(key)) return PALETTE[8];
  if (/phone|hotlink/.test(key)) return PALETTE[9];
  if (/astro|subscription|tv/.test(key)) return PALETTE[10];
  return PALETTE[11];
}

/** A steady colour for a payment QR tile, chosen from its id (app.js `tone`; the last grey is never used). */
export function qrTone(id: string): CategoryStyle {
  return PALETTE[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % (PALETTE.length - 1)];
}
