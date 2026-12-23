import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import Shell from './Shell';
// Fredoka for the whole app, bundled so it works offline. It tops out at 700, which also serves the 800/900 the CSS asks for.
import '@fontsource/fredoka/latin-500.css';
import '@fontsource/fredoka/latin-600.css';
import '@fontsource/fredoka/latin-700.css';
import './styles.css';
import { isIOS, isStandalone, registerServiceWorker } from './lib/reminders';
import { fitViewport } from './lib/viewport';
import { initSound } from './lib/sound';
import { parseState, readSaved } from './lib/store';

// The window's real height, as --app-h, and a vp-cut class when an installed iPhone app's window
// stops above the screen's bottom edge (see lib/viewport). Never the screen height: on iOS 26 the
// window can be shorter than the screen, and anything taller than the window gets cut off.
function insetTop(): number {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;padding-top:env(safe-area-inset-top)';
  document.body.appendChild(el);
  const v = parseFloat(getComputedStyle(el).paddingTop) || 0;
  el.remove();
  return v;
}
function setAppHeight() {
  const portrait = window.matchMedia('(orientation: portrait)').matches;
  const full = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  const fit = fitViewport({ inner: window.innerHeight, full, insetTop: insetTop(), iosApp: isIOS() && isStandalone() });
  document.documentElement.style.setProperty('--app-h', `${fit.height}px`);
  document.documentElement.classList.toggle('vp-cut', fit.bottomCut);
}
setAppHeight();
window.addEventListener('resize', setAppHeight);
window.addEventListener('orientationchange', () => setTimeout(setAppHeight, 300));

// Sound starts here and not in the water home, so opening on KakiBudget has music too.
function savedSettings() {
  try { return parseState(readSaved())?.settings; } catch { return undefined; }
}
initSound(savedSettings());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Shell />
  </StrictMode>,
);

registerServiceWorker();

// Splash (inline in index.html): once React has painted, hold it to ~700ms from page start, then fade it and remove it.
// index.html also has a 2.5s fallback timer in case this never runs.
function dismissSplash() {
  const el = document.getElementById('splash');
  if (!el) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait = Math.max(0, 700 - performance.now());
  setTimeout(() => {
    if (reduced) return el.remove();
    el.classList.add('out');
    el.addEventListener('transitionend', () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 400);
  }, wait);
}
requestAnimationFrame(() => requestAnimationFrame(dismissSplash));
