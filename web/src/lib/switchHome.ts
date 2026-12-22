import { flushSync } from 'react-dom';
import type { HomeName } from './home';

/** How the change of home is shown. 'hop' is the fallback without View Transitions (before iOS 18): only the title letters move. */
export type SwitchStyle = 'slide' | 'fade' | 'hop' | 'none';

/** Calm (the phone's Reduce Motion, or KakiBudget's Animations switch) never slides: a short fade, or a plain cut. */
export function switchStyle(o: { supported: boolean; calm: boolean }): SwitchStyle {
  if (o.supported) return o.calm ? 'fade' : 'slide';
  return o.calm ? 'none' : 'hop';
}

export const canTransition = (): boolean => typeof document !== 'undefined' && typeof document.startViewTransition === 'function';

/**
 * Swap homes with `update`. The browser keeps a picture of the old home and moves that, so only one home is ever
 * mounted. The CSS (title-menu.css) reads html[data-switch] for the direction. Resolves when the motion is over.
 */
export async function runSwitch(to: HomeName, style: SwitchStyle, update: () => void): Promise<void> {
  if (style === 'hop' || style === 'none') {
    update();
    return;
  }
  const root = document.documentElement;
  root.dataset.switch = style === 'fade' ? 'fade' : `to-${to}`;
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
  }
}
