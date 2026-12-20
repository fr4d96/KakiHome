/** Pull-to-refresh maths, kept apart from the touch handling so it can be tested. */

/** How far (px, after damping) the page must be pulled before letting go syncs. */
export const PULL_THRESHOLD = 72;
/** The page never travels further than this, however far the finger goes. */
export const PULL_MAX = 120;
/** Where the page rests while a sync runs and its result shows. */
export const PULL_HOLD = 64;
/** The finger must move this far (px) before we decide whether it is a pull, a scroll or a sideways swipe. */
export const PULL_SLOP = 10;

const SOFTNESS = PULL_MAX * 0.8;

/** Elastic travel for a finger that moved `dy` px down: follows the finger at first, then slows towards PULL_MAX. */
export function dampPull(dy: number): number {
  if (!(dy > 0)) return 0;
  return PULL_MAX * (1 - Math.exp(-dy / SOFTNESS));
}

export const pastThreshold = (distance: number): boolean => distance >= PULL_THRESHOLD;

export type PullIntent = 'wait' | 'pull' | 'ignore';

/** Is this touch a pull? Only a mostly-downward move is; upward or sideways moves are left to normal scrolling. */
export function pullIntent(dx: number, dy: number): PullIntent {
  if (Math.hypot(dx, dy) < PULL_SLOP) return 'wait';
  return dy > 0 && dy > Math.abs(dx) * 1.5 ? 'pull' : 'ignore';
}
