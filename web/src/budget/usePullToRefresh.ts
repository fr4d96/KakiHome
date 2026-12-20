import { useEffect, useRef, useState, type RefObject } from 'react';
import { PULL_HOLD, dampPull, pastThreshold, pullIntent } from './lib/pull';

export type PullPhase = 'idle' | 'pulling' | 'ready' | 'busy';

/**
 * Pull-to-refresh for a scroll container. A pull starts only when a touch begins with the container at the top and no
 * bottom sheet open, and moves mainly downward. The distance goes straight to the `--pull` CSS variable (no re-render per
 * move); React only hears about phase changes. The page springs back as soon as `onRefresh` settles.
 */
export function usePullToRefresh(target: RefObject<HTMLElement | null>, onRefresh: () => Promise<void>): { phase: PullPhase } {
  const [state, setState] = useState<{ phase: PullPhase }>({ phase: 'idle' });
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;

  useEffect(() => {
    const el = target.current;
    if (!el) return;
    let phase: PullPhase = 'idle';
    let track: { x: number; y: number; mode: 'wait' | 'pull' | 'ignore'; origin: number } | null = null;
    let distance = 0;
    let dead = false;

    const setPhase = (p: PullPhase) => { phase = p; setState({ phase: p }); };
    let settle = 0;
    const move = (d: number, spring: boolean) => {
      distance = d;
      window.clearTimeout(settle);
      // The content only carries a transform while it moves: a transform at rest would make every section its own layer.
      el.classList.add('b-pull-on');
      if (d === 0) settle = window.setTimeout(() => el.classList.remove('b-pull-on'), spring ? 340 : 0);
      el.classList.toggle('b-pull-spring', spring);
      el.style.setProperty('--pull', String(d));
    };
    const rest = () => { move(0, true); setPhase('idle'); };

    const onStart = (e: TouchEvent) => {
      track = null;
      if (phase === 'busy' || e.touches.length !== 1 || el.scrollTop > 0) return;
      if (document.querySelector('.sheet-wrap.open')) return;
      track = { x: e.touches[0].clientX, y: e.touches[0].clientY, mode: 'wait', origin: 0 };
    };
    const onMove = (e: TouchEvent) => {
      if (!track || track.mode === 'ignore') return;
      if (e.touches.length !== 1 || el.scrollTop > 0) { if (track.mode === 'pull') rest(); track = null; return; }
      const t = e.touches[0];
      if (track.mode === 'wait') {
        const intent = pullIntent(t.clientX - track.x, t.clientY - track.y);
        if (intent === 'wait') return;
        track.mode = intent;
        if (intent === 'ignore') return;
        track.origin = t.clientY; // the pull starts from here, so the page does not jump by the slop
        setPhase('pulling');
      }
      if (e.cancelable) e.preventDefault(); // only while pulling: stops iOS rubber-banding the page too
      const d = dampPull(t.clientY - track.origin);
      move(d, false);
      const ready = pastThreshold(d);
      if (ready && phase === 'pulling') { setPhase('ready'); navigator.vibrate?.(10); }
      else if (!ready && phase === 'ready') setPhase('pulling');
    };
    const onEnd = async () => {
      const t = track;
      track = null;
      if (!t || t.mode !== 'pull') return;
      if (phase !== 'ready') { rest(); return; }
      setPhase('busy');
      move(PULL_HOLD, true);
      try { await refresh.current(); } catch { /* the sync's own status shows what went wrong */ }
      if (!dead) rest();
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      dead = true;
      window.clearTimeout(settle);
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
      el.style.removeProperty('--pull');
      el.classList.remove('b-pull-spring', 'b-pull-on');
    };
  }, [target]);

  return state;
}
