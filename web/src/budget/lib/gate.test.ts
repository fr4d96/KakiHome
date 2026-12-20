import { describe, expect, it } from 'vitest';
import { canSave, gateNote, gateState } from './gate';

const on = { fixed: 'on', jars: 'on', settings: 'on' } as const;

describe('gateState', () => {
  it('sample mode is never gated, whatever else is true', () => {
    expect(gateState({ sample: true, connected: false, support: on })).toBe('sample');
    expect(gateState({ sample: true, connected: true, support: { ...on, jars: 'old' } })).toBe('sample');
  });
  it('real data with no Sheet connected needs setup', () => {
    expect(gateState({ sample: false, connected: false, support: on })).toBe('setup');
    expect(gateState({ sample: false, connected: false, support: { fixed: 'old', jars: 'old', settings: 'old' } })).toBe('setup');
  });
  it('a connected Sheet whose script lacks fixed costs, jars or settings is outdated', () => {
    for (const k of ['fixed', 'jars', 'settings'] as const) {
      expect(gateState({ sample: false, connected: true, support: { ...on, [k]: 'old' } })).toBe('outdated');
    }
  });
  it('connected and up to date, or not yet known (offline saves queue), is ready', () => {
    expect(gateState({ sample: false, connected: true, support: on })).toBe('ready');
    expect(gateState({ sample: false, connected: true, support: { fixed: 'unknown', jars: 'unknown', settings: 'unknown' } })).toBe('ready');
  });
  it('only sample and ready may save, and each blocked state has its own note', () => {
    expect(['sample', 'ready', 'setup', 'outdated'].map((g) => canSave(g as 'sample'))).toEqual([true, true, false, false]);
    expect(gateNote('setup')).toMatch(/Connect your Google Sheet/);
    expect(gateNote('outdated')).toMatch(/out of date/);
  });
});
