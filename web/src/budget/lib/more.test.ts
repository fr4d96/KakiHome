import { describe, expect, it } from 'vitest';
import { deleteEntryMessage, deleteFundMessage, entrySaveNote, importIsDestructive, importMessage, isPayHash, motionLabel, motionOn, resetReal, startsInSample, welcomeBack } from './more';
import { opFromAction } from './sheet';
import { actions } from './store';

const info = { fileName: 'b.json', entries: 3, funds: 1, existing: 0, connected: false, sampleFile: false };

describe('import wording (app.js importJson)', () => {
  it('first import over nothing', () => {
    expect(importMessage(info)).toBe('Import 3 expenses and 1 funds from "b.json"?\n\nThis will open your real tracker, not the sample playground.');
    expect(importIsDestructive(info)).toBe(false);
  });
  it('warns about replacing data, the Sheet and sample files', () => {
    const m = importMessage({ ...info, existing: 4, connected: true, sampleFile: true });
    expect(m).toContain('This replaces your real tracker data. Download a backup first to keep a copy.');
    expect(m).toContain('It also replaces expenses and funds in your connected Google Sheet.');
    expect(m).toContain('This file is marked as sample data.');
    expect(importIsDestructive({ existing: 0, connected: true })).toBe(true);
    expect(importIsDestructive({ existing: 2, connected: false })).toBe(true);
  });
});

describe('reset wording and Sheet traffic', () => {
  it('says the Sheet is emptied only when connected', () => {
    expect(resetReal(false).message).not.toMatch(/Sheet/);
    expect(resetReal(true).message).toContain('will also be deleted from your connected Google Sheet');
  });
  it('import and reset both go to the Sheet as a replace', () => {
    const data = { entries: [], funds: [] };
    expect(opFromAction(actions.replaceAll(data))?.action).toBe('replace');
    expect(opFromAction(actions.reset())).toEqual({ action: 'replace', entries: [], funds: [] });
  });
  it('QR and preference actions never reach the Sheet', () => {
    expect(opFromAction(actions.putQr({ label: 'A', note: '', image: 'data:image/png;base64,AA==' }))).toBeNull();
    expect(opFromAction(actions.delQr('x'))).toBeNull();
    expect(opFromAction(actions.setPrefs({ reduceMotion: true }))).toBeNull();
  });
});

describe('motion and deep link', () => {
  it('device reduce-motion always wins', () => {
    expect(motionOn(true, false)).toBe(false);
    expect(motionOn(false, true)).toBe(false);
    expect(motionOn(false, false)).toBe(true);
    expect(motionLabel(true, false)).toMatch(/reduced-motion/);
    expect(motionLabel(false, true)).toMatch(/^Off\./);
    expect(motionLabel(false, false)).toMatch(/^On\./);
  });
  it('recognises the pay links', () => {
    for (const h of ['#pay', '#budget/pay', '#/budget/pay']) expect(isPayHash(h)).toBe(true);
    for (const h of ['', '#budget', '#payment', '#budget/pay/x']) expect(isPayHash(h)).toBe(false);
  });
  it('welcome back text', () => {
    expect(welcomeBack(true)).toBe('Welcome back to your own story.');
    expect(welcomeBack(false)).toMatch(/fresh page/);
  });
});

describe('parity with app.js', () => {
  const fresh = { hasData: false, started: false, blocked: false, connected: false, queued: 0 };
  it('sample only for a brand-new install', () => {
    expect(startsInSample(fresh)).toBe(true);
    expect(startsInSample({ ...fresh, hasData: true })).toBe(false);
    expect(startsInSample({ ...fresh, started: true })).toBe(false);
    expect(startsInSample({ ...fresh, blocked: true })).toBe(false);
    expect(startsInSample({ ...fresh, connected: true })).toBe(false); // saved connection, no local data: load the Sheet
    expect(startsInSample({ ...fresh, queued: 2 })).toBe(false);
  });
  it('delete and save wording mention the Sheet only when connected', () => {
    expect(deleteEntryMessage('Lunch', 'RM 12.00', false)).toBe('Delete Lunch (RM 12.00)?');
    expect(deleteEntryMessage('Lunch', 'RM 12.00', true)).toBe('Delete Lunch (RM 12.00)? This also deletes it from your Google Sheet.');
    expect(deleteFundMessage('Gold', 'RM 7,000.00', true)).toBe('Delete Gold (RM 7,000.00)? This also removes it from your Sheet.');
    expect(entrySaveNote(false, true)).toBe('Saved locally first, then sent to your Sheet.');
    expect(entrySaveNote(false, false)).toBe('Connect your Google Sheet to save. Nothing is saved until then.');
    expect(entrySaveNote(true, true)).toBe('Sample mode. Your real data is untouched.');
  });
});
