import { describe, expect, it } from 'vitest';
import { switchStyle } from './switchHome';

describe('switchStyle', () => {
  it('slides where the browser can', () => expect(switchStyle({ supported: true, calm: false })).toBe('slide'));
  it('never slides when motion is reduced', () => {
    expect(switchStyle({ supported: true, calm: true })).toBe('fade');
    expect(switchStyle({ supported: false, calm: true })).toBe('none');
  });
  it('falls back to the letter hop', () => expect(switchStyle({ supported: false, calm: false })).toBe('hop'));
});
