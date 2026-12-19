/** Savings jars: balances, progress, grouping and the one rule that matters (a jar never goes below zero). Pure, no UI. */
import { monthName } from './dates';
import type { Jar, JarMove } from './types';
import { MAX_AMOUNT, round } from './util';

/** Emoji offered for a jar. */
export const JAR_EMOJIS = ['🏝️', '✈️', '🎁', '🚗', '🏠', '🎓', '💍', '🐶', '🛟', '🎮', '💻', '🍜'];

/** Liquid colours, in the app's palette. */
export const JAR_COLORS: { color: string; name: string }[] = [
  { color: '#22c495', name: 'Mint' },
  { color: '#4fb8ff', name: 'Sky' },
  { color: '#ffb81f', name: 'Honey' },
  { color: '#ff7a66', name: 'Coral' },
  { color: '#ff8fc1', name: 'Pink' },
  { color: '#a78bfa', name: 'Grape' },
];
export const DEFAULT_JAR_COLOR = JAR_COLORS[0].color;
export const DEFAULT_JAR_EMOJI = '🫙';

export const MAX_JARS = 60;
export const MAX_JAR_MOVES = 3000;

/** The money in the jar. */
export const balance = (jar: Jar): number => round(jar.moves.reduce((s, m) => s + m.amount, 0));

/** All jars together. */
export const totalSaved = (jars: Jar[]): number => round(jars.reduce((s, j) => s + balance(j), 0));

/** Net change across all jars in a YYYY-MM month (deposits minus spendings). */
export const monthNet = (jars: Jar[], month: string): number =>
  round(jars.reduce((s, j) => s + j.moves.reduce((t, m) => (m.date.slice(0, 7) === month ? t + m.amount : t), 0), 0));

export const goalReached = (jar: Jar): boolean => !!jar.goal && balance(jar) >= jar.goal;

/** 0..1 of the goal (capped), or null when the jar has no goal. */
export function progress(jar: Jar): number | null {
  if (!jar.goal || jar.goal <= 0) return null;
  return Math.max(0, Math.min(1, balance(jar) / jar.goal));
}

/** "43%" style whole percent of the goal (the jar can show 100% only once it is really reached). */
export function percent(jar: Jar): number | null {
  const p = progress(jar);
  if (p === null) return null;
  const raw = Math.floor(p * 100);
  return raw >= 100 && !goalReached(jar) ? 99 : raw;
}

/** How full to draw the jar, 0..1. With a goal: balance / goal. Without: relative to the biggest jar. A little is always visible once there is money. */
export function fillLevel(jar: Jar, biggest: number): number {
  const b = balance(jar);
  if (b <= 0) return 0;
  const raw = jar.goal ? b / jar.goal : biggest > 0 ? b / biggest : 0;
  return Math.max(0.08, Math.min(1, raw));
}

/** The biggest balance among the jars (the yardstick for jars with no goal). */
export const biggestBalance = (jars: Jar[]): number => jars.reduce((m, j) => Math.max(m, balance(j)), 0);

/** Chronological order: by date, deposits before spendings on the same day, then as stored. */
function chronological(moves: JarMove[]): JarMove[] {
  return moves.map((m, i) => ({ m, i }))
    .sort((a, b) => a.m.date.localeCompare(b.m.date) || Number(b.m.amount > 0) - Number(a.m.amount > 0) || a.i - b.i)
    .map((x) => x.m);
}

/** The first move that would leave the jar below zero (so the ledger is not valid), or null. */
function firstOverdraw(moves: JarMove[]): JarMove | null {
  let run = 0;
  for (const m of chronological(moves)) {
    run = round(run + m.amount);
    if (run < 0) return m;
  }
  return null;
}

/** The newest move (by date; on the same day, a spend counts after a deposit), or null for an empty jar. */
export const lastMove = (jar: Jar): JarMove | null => {
  const order = chronological(jar.moves);
  return order.length ? order[order.length - 1] : null;
};

export type MoveGroup = { month: string; label: string; net: number; items: { move: JarMove; total: number }[] };

/** History, newest month first, each move with the jar's running total right after it. */
export function groupMoves(jar: Jar): MoveGroup[] {
  const order = chronological(jar.moves);
  let run = 0;
  const withTotal = order.map((move) => { run = round(run + move.amount); return { move, total: run }; }).reverse();
  const groups: MoveGroup[] = [];
  for (const item of withTotal) {
    const month = item.move.date.slice(0, 7);
    let g = groups[groups.length - 1];
    if (!g || g.month !== month) { g = { month, label: monthName(month, true), net: 0, items: [] }; groups.push(g); }
    g.net = round(g.net + item.move.amount);
    g.items.push(item);
  }
  return groups;
}

export type JarResult = { jar: Jar; error?: undefined } | { jar?: undefined; error: string };

const friendly = (jar: Jar): string => `${jar.name} doesn't hold that much yet. Spend a little less, or add money first.`;

/** Validate the amount typed for a move (positive number); returns an error text or ''. */
export function moveAmountError(text: string): string {
  const n = Number(text);
  if (text.trim() === '' || !Number.isFinite(n) || n <= 0) return 'Enter an amount bigger than zero.';
  if (n > MAX_AMOUNT) return 'That amount is too large.';
  return '';
}

/** Add a move, or replace the one with the same id. A spend that would take the jar below 0 is refused. */
export function withMove(jar: Jar, move: JarMove): JarResult {
  const exists = jar.moves.some((m) => m.id === move.id);
  if (!exists && jar.moves.length >= MAX_JAR_MOVES) return { error: 'This jar has a lot of history already. Remove some old moves first.' };
  const moves = exists ? jar.moves.map((m) => (m.id === move.id ? move : m)) : [...jar.moves, move];
  const bad = firstOverdraw(moves);
  if (bad) return { error: friendly(jar) };
  return { jar: { ...jar, moves } };
}

/** Remove a move. Refused when later spendings relied on it. */
export function withoutMove(jar: Jar, id: string): JarResult {
  const moves = jar.moves.filter((m) => m.id !== id);
  if (firstOverdraw(moves)) return { error: 'Later spendings rely on this one. Remove or lower those first.' };
  return { jar: { ...jar, moves } };
}
