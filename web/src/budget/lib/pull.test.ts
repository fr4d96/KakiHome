import { describe, expect, it } from 'vitest';
import { PULL_MAX, PULL_THRESHOLD, dampPull, pastThreshold, pullIntent } from './pull';

describe('dampPull', () => {
  it('is zero for no or upward movement', () => {
    expect(dampPull(0)).toBe(0);
    expect(dampPull(-40)).toBe(0);
    expect(dampPull(NaN)).toBe(0);
  });
  it('grows with the finger, and trails it further out', () => {
    expect(dampPull(20)).toBeGreaterThan(0);
    expect(dampPull(150)).toBeLessThan(150);
    expect(dampPull(100)).toBeGreaterThan(dampPull(50));
  });
  it('slows down further out', () => {
    expect(dampPull(200) - dampPull(150)).toBeLessThan(dampPull(50) - dampPull(0));
  });
  it('never passes the cap', () => {
    expect(dampPull(5000)).toBeLessThanOrEqual(PULL_MAX);
    expect(dampPull(5000)).toBeGreaterThan(PULL_MAX - 1);
  });
  it('can reach the threshold with a normal pull', () => {
    expect(pastThreshold(dampPull(60))).toBe(false);
    expect(pastThreshold(dampPull(130))).toBe(true);
  });
});

describe('pastThreshold', () => {
  it('flips at the threshold', () => {
    expect(pastThreshold(PULL_THRESHOLD - 0.1)).toBe(false);
    expect(pastThreshold(PULL_THRESHOLD)).toBe(true);
  });
});

describe('pullIntent', () => {
  it('waits for a small move', () => { expect(pullIntent(2, 3)).toBe('wait'); });
  it('pulls on a mostly downward move', () => { expect(pullIntent(3, 20)).toBe('pull'); });
  it('ignores upward moves', () => { expect(pullIntent(0, -30)).toBe('ignore'); });
  it('ignores sideways and diagonal swipes', () => {
    expect(pullIntent(30, 4)).toBe('ignore');
    expect(pullIntent(20, 22)).toBe('ignore');
  });
});
