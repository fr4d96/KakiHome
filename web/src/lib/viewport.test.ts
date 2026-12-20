import { describe, expect, it } from 'vitest';
import { fitViewport } from './viewport';

describe('fitViewport', () => {
  it('translucent status bar with a short window: fit the window, drop the bottom inset', () => {
    expect(fitViewport({ inner: 812, full: 874, insetTop: 62, iosApp: true })).toEqual({ height: 812, bottomCut: true });
  });
  it('default status bar: the window starts below it, so it is short but not cut', () => {
    expect(fitViewport({ inner: 812, full: 874, insetTop: 0, iosApp: true })).toEqual({ height: 812, bottomCut: false });
  });
  it('translucent status bar with a full window: nothing to fix', () => {
    expect(fitViewport({ inner: 874, full: 874, insetTop: 62, iosApp: true })).toEqual({ height: 874, bottomCut: false });
  });
  it('a browser tab is never treated as cut', () => {
    expect(fitViewport({ inner: 700, full: 874, insetTop: 62, iosApp: false })).toEqual({ height: 700, bottomCut: false });
  });
});
