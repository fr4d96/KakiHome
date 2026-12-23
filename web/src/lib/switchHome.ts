import { flushSync } from 'react-dom';
import type { HomeName } from './home';

/** How the change of home is shown. 'cut' is for browsers without View Transitions (before iOS 18). */
export type SwitchStyle = 'slide' | 'fade' | 'cut';

/** Calm (the phone's Reduce Motion, or KakiBudget's Animations switch) never slides: a short fade instead. */
export function switchStyle(o: { supported: boolean; calm: boolean }): SwitchStyle {
  if (!o.supported) return 'cut';
  return o.calm ? 'fade' : 'slide';
}

export const canTransition = (): boolean => typeof document !== 'undefined' && typeof document.startViewTransition === 'function';

/** Two frames, so what was just changed is on screen; a timer covers a hidden page, where frames never come. */
const painted = () =>
  new Promise<void>((done) => {
    const t = setTimeout(done, 80);
    requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); done(); }));
  });

/**
 * Swap homes with `update`. The browser keeps a picture of the old home and moves that, so only one home is ever
 * mounted. The CSS (home-switch.css) reads html[data-switch] for the direction. Resolves when the motion is over.
 */
export async function runSwitch(to: HomeName, style: SwitchStyle, update: () => void): Promise<void> {
  if (style === 'cut') {
    update();
    return;
  }
  const root = document.documentElement;
  root.dataset.switch = style === 'fade' ? 'fade' : `to-${to}`;
  // The iPhone's status bar can't change during the slide: give it the next home's colour first (#bar-tint, index.html).
  root.dataset.bar = to;
  await painted();
  let done = false;
  const once = () => {
    if (done) return;
    done = true;
    flushSync(update); // the new home must be in the page before the browser takes its picture
  };
  try {
    const t = document.startViewTransition(once);
    t.ready.catch(() => {}); // skipped (app in the background, say): the swap itself still happens
    await t.finished;
  } catch {
    once();
  } finally {
    delete root.dataset.switch;
    delete root.dataset.bar;
  }
}
