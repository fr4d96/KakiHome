import { useEffect, useReducer } from 'react';
import { DEFAULT_PET, cleanPetName, isPetId, type PetId } from './pets';
import { emptyShop, parseShop, type Shop } from './shop';

export type Entry = { id: string; t: number; ml: number };

export type Unit = 'ml' | 'gulps';

export type Settings = {
  goal: number;          // ml per day
  remind: boolean;       // reminders on/off
  start: string;         // "08:00"
  end: string;           // "22:00"
  interval: number;      // minutes between reminders
  cups: number[];        // quick-add sizes in ml
  unit: Unit;            // how amounts are shown and entered (always stored as ml)
  gulpMl: number;        // estimated ml in one gulp
  gulpCups: number[];    // quick-add sizes in gulps
  pet: PetId;            // which water creature you raise
  petName: string;       // your name for it ('' = the creature's default name)
  sfxEnabled: boolean;   // sound effects
  musicEnabled: boolean; // background music (iPhones hold it back until the first touch)
  shop: Shop;            // coins spent + items owned / worn / switched on (coins earned are derived)
};

/** Rough gulp sizes: an adult swallow from a glass is roughly 20–45 ml. */
export const GULP_SIZES = [
  { ml: 20, label: 'Small sips' },
  { ml: 30, label: 'Normal sips' },
  { ml: 45, label: 'Big sips' },
] as const;

export type State = {
  entries: Record<string, Entry[]>; // keyed by local YYYY-MM-DD
  settings: Settings;
  /** Days the pet was revived from overdrinking. A revived day never counts as hitting the goal. */
  revived?: Record<string, Revive>;
};

/** One revive: the day's log was shrunk to `ml` (the goal); the day keeps at least the `xp` and the number of
 *  cleared `quests` (and so their coins) it had before. */
export type Revive = { ml: number; xp: number; quests: number };

export type Action =
  | { type: 'revive'; day: string; goal: number; xp: number; quests: number }
  | { type: 'add'; ml: number; day: string }
  | { type: 'remove'; id: string; day: string }
  | { type: 'settings'; patch: Partial<Settings> }
  | { type: 'reset' }
  | { type: 'replace'; state: State };

const KEY = 'mizu.v1';

export const defaultSettings: Settings = {
  goal: 2000,
  remind: false,
  start: '08:00',
  end: '22:00',
  interval: 90,
  cups: [150, 250, 500],
  unit: 'ml',
  gulpMl: 30,
  gulpCups: [2, 5, 10],
  pet: DEFAULT_PET,
  petName: '',
  sfxEnabled: true,
  musicEnabled: true,
  shop: emptyShop,
};

const initial: State = { entries: {}, settings: defaultSettings };

export function dayKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Strictly validate a stored/imported state. Returns null if anything is off,
 * so a bad backup is rejected as a whole instead of half-applied.
 */
export function parseState(raw: unknown): State | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { entries?: unknown; settings?: unknown };
  if (!r.entries || typeof r.entries !== 'object' || Array.isArray(r.entries)) return null;
  const entries: Record<string, Entry[]> = {};
  for (const [day, list] of Object.entries(r.entries as Record<string, unknown>)) {
    if (!DAY_RE.test(day) || !Array.isArray(list)) return null;
    const out: Entry[] = [];
    for (const e of list) {
      if (!e || typeof e !== 'object') return null;
      const { id, t, ml } = e as Partial<Entry>;
      if (typeof id !== 'string' || !isNum(t) || !isNum(ml) || ml <= 0 || ml > 10000) return null;
      out.push({ id, t, ml });
    }
    entries[day] = out;
  }
  const s = (r.settings && typeof r.settings === 'object' ? r.settings : {}) as Partial<Settings>;
  const settings: Settings = { ...defaultSettings };
  if (isNum(s.goal)) settings.goal = s.goal;
  if (typeof s.remind === 'boolean') settings.remind = s.remind;
  if (typeof s.start === 'string') settings.start = s.start;
  if (typeof s.end === 'string') settings.end = s.end;
  if (isNum(s.interval)) settings.interval = s.interval;
  if (Array.isArray(s.cups) && s.cups.length && s.cups.every(isNum)) settings.cups = s.cups;
  if (s.unit === 'ml' || s.unit === 'gulps') settings.unit = s.unit;
  if (isNum(s.gulpMl) && s.gulpMl >= 5 && s.gulpMl <= 200) settings.gulpMl = s.gulpMl;
  if (Array.isArray(s.gulpCups) && s.gulpCups.length && s.gulpCups.every(isNum)) settings.gulpCups = s.gulpCups;
  // Unknown creatures (e.g. from a newer app version) fall back to the default instead of rejecting the backup.
  settings.pet = isPetId(s.pet) ? s.pet : DEFAULT_PET;
  settings.petName = cleanPetName(s.petName);
  if (typeof s.sfxEnabled === 'boolean') settings.sfxEnabled = s.sfxEnabled;
  if (typeof s.musicEnabled === 'boolean') settings.musicEnabled = s.musicEnabled;
  settings.shop = parseShop(s.shop);
  const revived = parseRevived((r as { revived?: unknown }).revived);
  return revived ? { entries, settings, revived } : { entries, settings };
}

/** The raw saved state, as written by useStore (for backups). */
export function readSaved(): unknown {
  const raw = localStorage.getItem(KEY);
  return raw ? JSON.parse(raw) : { entries: {}, settings: defaultSettings };
}

const REPLACE_EVENT = 'mizu:replace';

/** Swap the whole app state (e.g. from a backup); the mounted store picks it up and saves it. */
export function replaceState(state: State) {
  window.dispatchEvent(new CustomEvent<State>(REPLACE_EVENT, { detail: state }));
}

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return initial;
    const parsed = JSON.parse(raw) as Partial<State>;
    const settings: Settings = { ...defaultSettings, ...(parsed.settings ?? {}) };
    if (!isPetId(settings.pet)) settings.pet = DEFAULT_PET;
    settings.petName = cleanPetName(settings.petName);
    settings.shop = parseShop(settings.shop);
    const revived = parseRevived(parsed.revived);
    return { entries: parsed.entries ?? {}, settings, ...(revived ? { revived } : {}) };
  } catch {
    return initial;
  }
}

function reducer(state: State, a: Action): State {
  switch (a.type) {
    case 'add': {
      const list = state.entries[a.day] ?? [];
      return {
        ...state,
        entries: { ...state.entries, [a.day]: [...list, { id: uid(), t: Date.now(), ml: a.ml }] },
      };
    }
    case 'remove': {
      const list = (state.entries[a.day] ?? []).filter((e) => e.id !== a.id);
      return { ...state, entries: { ...state.entries, [a.day]: list } };
    }
    case 'revive': {
      // Shrink every drink by the same factor so the day's total is back at the goal (e.g. 32/32 sips).
      // Each drink keeps its time and still counts as a drink, so quests like "4 separate times" hold.
      const old = state.entries[a.day] ?? [];
      const total = old.reduce((n, e) => n + e.ml, 0);
      const revived = { ...state.revived, [a.day]: { ml: a.goal, xp: a.xp, quests: a.quests } };
      if (total <= a.goal || old.length > a.goal) return { ...state, revived };
      const list = old.map((e) => ({ ...e, ml: Math.max(1, Math.floor((e.ml * a.goal) / total)) }));
      // Rounding leaves a few ml over or under: settle them on the biggest drink.
      const big = list.reduce((b, e, i) => (e.ml > list[b].ml ? i : b), 0);
      list[big] = { ...list[big], ml: list[big].ml + a.goal - list.reduce((n, e) => n + e.ml, 0) };
      return {
        ...state,
        entries: { ...state.entries, [a.day]: list },
        revived,
      };
    }
    case 'settings':
      return { ...state, settings: { ...state.settings, ...a.patch } };
    case 'replace':
      return a.state;
    case 'reset':
      // The shop goes too: its coins came from the history being erased.
      return { ...initial, settings: { ...state.settings, remind: false, shop: emptyShop } };
  }
}

export function useStore() {
  const [state, dispatch] = useReducer(reducer, undefined, load);
  useEffect(() => {
    const on = (e: Event) => dispatch({ type: 'replace', state: (e as CustomEvent<State>).detail });
    window.addEventListener(REPLACE_EVENT, on);
    return () => window.removeEventListener(REPLACE_EVENT, on);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage full or unavailable — keep running in memory */
    }
  }, [state]);
  return [state, dispatch] as const;
}

/** ml → number in the chosen unit. `up` rounds gulps up (for "left to go", so it never says 0 too early). */
export function inUnit(ml: number, s: Settings, up = false): number {
  if (s.unit === 'ml') return ml;
  const g = ml / s.gulpMl;
  return up ? Math.ceil(g) : Math.round(g);
}

export function unitLabel(n: number, s: Settings): string {
  return s.unit === 'ml' ? 'ml' : n === 1 ? 'sip' : 'sips';
}

/** e.g. "250 ml" or "8 sips". */
export function fmtAmount(ml: number, s: Settings, up = false): string {
  const n = inUnit(ml, s, up);
  return `${n.toLocaleString()} ${unitLabel(n, s)}`;
}

export function totalFor(state: State, day: string): number {
  return (state.entries[day] ?? []).reduce((s, e) => s + e.ml, 0);
}

export function lastNDays(n: number): Date[] {
  const out: Date[] = [];
  const d = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d);
    x.setDate(d.getDate() - i);
    out.push(x);
  }
  return out;
}

export type Mood = 'fainted' | 'parched' | 'thirsty' | 'sleepy' | 'meh' | 'happy' | 'ecstatic' | 'stuffed' | 'overfed';

/** Share of the goal where the pet starts feeling full, and where they faint from drinking too much. */
export const STUFFED_AT = 1.25;
export const OVERFED_AT = 1.5;
/** How far behind the day's pace (as a share of the goal) before the pet starts to suffer. */
export const THIRSTY_BEHIND = 0.2;
export const PARCHED_BEHIND = 0.4;

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/**
 * Share of the daily goal you'd have drunk by `now` at an even pace through the
 * day window (Settings start → end, the same window reminders use). 0 before
 * the window opens, 1 after it closes.
 */
export function expectedShare(s: Pick<Settings, 'start' | 'end'>, now: Date = new Date()): number {
  const a = minutes(s.start);
  const b = minutes(s.end);
  if (b <= a) return 0; // odd window: don't judge pace
  const t = now.getHours() * 60 + now.getMinutes();
  return Math.max(0, Math.min(1, (t - a) / (b - a)));
}

/** `expected` is expectedShare() for now; leave it at 0 to judge by amount only. */
export function moodFor(pct: number, expected = 0): Mood {
  if (pct <= 0) return 'fainted'; // no water at all today: the pet is KO'd until you drink
  if (pct > OVERFED_AT) return 'overfed';
  if (pct >= STUFFED_AT) return 'stuffed';
  if (pct >= 1) return 'ecstatic';
  const behind = expected - pct;
  if (behind >= PARCHED_BEHIND) return 'parched';
  if (behind >= THIRSTY_BEHIND) return 'thirsty';
  if (pct >= 0.6) return 'happy';
  if (pct >= 0.25) return 'meh';
  return 'sleepy';
}

const lines: Record<Mood, string[]> = {
  fainted: ['x_x … water… please…', '{name} dried out and fainted! Drink to revive 💧', '*faint dusty gurgle*', 'So… thirsty… x_x'],
  parched: ['I’m drying up… 🥵', 'My scales are cracking!', 'Water… WATER! 🏜️', 'Can’t… swim… too dry…'],
  thirsty: ['Pant pant… so thirsty 💦', 'Hey, we’re falling behind!', 'A glass would really help…', 'My fins are drooping…'],
  sleepy: ['So… dry… 🥱', 'A tiny sip would wake me up!', 'My fins are crinkly. Water please?', 'Is it bath time yet?'],
  meh: ['Ooh, that helped!', 'Keep the waves coming 🌊', 'I can almost swim now!', 'Halfway to splashville.'],
  happy: ['Now we’re floating! ✨', 'Look at me paddle!', 'You’re a hydration hero.', 'Just a few more sips!'],
  stuffed: ['Oof… I’m so full 😵 no more please!', 'My belly is sloshing 🫃', 'Any more and I’ll overflow!', 'Let me float it off for a bit…'],
  overfed: ['Too… much… water… x_x', '{name} is waterlogged and fainted 🤢', '*bloated gurgle*', 'Ugh… see you tomorrow…'],
  ecstatic: ['GOAL! I’m glowing! 🎉', 'Best. Day. Ever.', 'Full tank, full heart 💙', 'We did it, partner!'],
};

/** Keep only well-formed revives. 1.1.3 saved a bare ml number per day, 1.1.4 had no quest count; both load with nothing extra kept. */
function parseRevived(raw: unknown): Record<string, Revive> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, Revive> = {};
  for (const [d, v] of Object.entries(raw)) {
    if (!DAY_RE.test(d)) continue;
    if (isNum(v)) out[d] = { ml: v, xp: 0, quests: 0 };
    else if (v && typeof v === 'object' && isNum((v as Revive).ml)) {
      const { ml, xp, quests } = v as Revive;
      out[d] = { ml, xp: isNum(xp) ? Math.max(0, xp) : 0, quests: isNum(quests) ? Math.max(0, Math.min(3, quests)) : 0 };
    }
  }
  return Object.keys(out).length ? out : undefined;
}

/** Did this day hit the goal? A day rescued with Revive never does: no badges, streaks, goal quest, XP bonus or stars. */
export function hitGoal(state: State, day: string, total = totalFor(state, day)): boolean {
  return total >= state.settings.goal && state.revived?.[day] === undefined;
}

/** Whether the pet was revived today and nothing more has been drunk since. */
export function isRevived(state: State, day: string, total: number): boolean {
  const at = state.revived?.[day]?.ml;
  return at !== undefined && total <= at;
}

export const REVIVED_LINE = '{name} is back! Easy on the water 💧';

/** A speech-bubble line; `{name}` becomes the pet's name. */
export function lineFor(mood: Mood, seed: number, name: string): string {
  const l = lines[mood];
  return l[Math.abs(seed) % l.length].replace('{name}', name);
}
