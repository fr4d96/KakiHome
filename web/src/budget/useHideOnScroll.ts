import { useEffect, useRef, useState, type RefObject } from 'react';

/** Ignore moves smaller than this (px): a resting finger or a tiny correction must not flip the title row. */
const STEP = 6;
/** Below this the title row always shows, so the top of a page looks as it always did. */
const TOP = 48;
/** While the row slides (ms), the page height changes under the scroll: those scroll events are not the finger. */
const SLIDE_MS = 320;

/**
 * Hides the title row while the page scrolls down and brings it back on the way up (Safari's toolbar does the same).
 * Returns true while it should be hidden. React only re-renders when that flips, never per scroll event. `reset` (the
 * open page, say) shows it again whenever it changes. The row's height goes to `--b-top-h` on its parent, so the CSS can
 * slide it out by exactly that much.
 */
export function useHideOnScroll(target: RefObject<HTMLElement | null>, row: RefObject<HTMLElement | null>, reset: unknown): boolean {
  const [hidden, setHidden] = useState(false);
  const state = useRef({ hidden: false, last: 0, lockUntil: 0 });

  useEffect(() => {
    state.current.hidden = false;
    state.current.last = target.current?.scrollTop ?? 0;
    setHidden(false);
  }, [reset, target]);

  useEffect(() => {
    const el = target.current;
    if (!el) return;
    const flip = (to: boolean) => {
      const s = state.current;
      if (s.hidden === to) return;
      s.hidden = to;
      s.lockUntil = performance.now() + SLIDE_MS;
      const r = row.current;
      if (to && r?.parentElement) r.parentElement.style.setProperty('--b-top-h', `${r.offsetHeight}px`);
      setHidden(to);
    };
    const onScroll = () => {
      const s = state.current;
      const y = el.scrollTop;
      if (y <= TOP) { s.last = y; flip(false); return; }
      if (performance.now() < s.lockUntil) { s.last = y; return; }
      // iOS bounces past the bottom and back: that "upward" move is not the reader going back up.
      if (y >= el.scrollHeight - el.clientHeight - 2) { s.last = y; return; }
      const dy = y - s.last;
      if (Math.abs(dy) < STEP) return;
      s.last = y;
      flip(dy > 0);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [target, row]);

  return hidden;
}
