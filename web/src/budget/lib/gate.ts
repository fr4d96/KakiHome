import type { FixedSupport, JarSupport, SettingsSupport } from './sheet';

/**
 * Where KakiBudget stands before it may save real data (Sheet-first):
 * 'sample' (demo data, never saved or sent), 'setup' (no Sheet connected yet), 'outdated' (the Sheet's script
 * is older than this app) or 'ready' (connected and up to date, or not yet known: offline saves are queued).
 */
export type Gate = 'sample' | 'setup' | 'outdated' | 'ready';

export function gateState(o: { sample: boolean; connected: boolean; support: { fixed: FixedSupport; jars: JarSupport; settings: SettingsSupport } }): Gate {
  if (o.sample) return 'sample';
  if (!o.connected) return 'setup';
  const s = o.support;
  return s.fixed === 'old' || s.jars === 'old' || s.settings === 'old' ? 'outdated' : 'ready';
}

/** May real data be saved? */
export const canSave = (g: Gate): boolean => g === 'sample' || g === 'ready';

/** The line a form shows when a save was refused by the gate. */
export function gateNote(g: Gate): string {
  return g === 'outdated' ? "Your Sheet's script is out of date. Update it to keep saving." : 'Connect your Google Sheet first. Nothing is saved until then.';
}
