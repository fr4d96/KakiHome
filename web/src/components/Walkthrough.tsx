import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { isStandalone, isTauri } from '../lib/reminders';
import { installMode, installNow, onInstallChange, dismissInstall, type InstallMode } from '../lib/install';
import { AndroidSteps, IosSteps, MacSteps } from './InstallPrompt';
import { PetPicker } from './PetPicker';
import { petName } from '../lib/pets';
import type { Settings } from '../lib/store';

const SEEN_KEY = 'mizu.walkthroughSeen';

/** First-run only: browser visitors who haven't installed the app (never standalone / Tauri). */
export function shouldAutoShowWalkthrough(): boolean {
  if (isTauri || isStandalone()) return false;
  try {
    return !localStorage.getItem(SEEN_KEY);
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* storage unavailable: worst case it shows again next visit */
  }
}

/** Steps with the pet's current name filled in. `target` is a data-tour id in App.tsx; no target (or not on screen) = centered card. */
const baseSteps = (name: string): Step[] => [
  {
    icon: '🥚',
    title: 'Pick your buddy',
    body: 'Choose the water creature you’ll raise. You can switch or rename them anytime in Settings.',
    picker: true,
  },
  {
    icon: '💧',
    title: `Keep ${name} hydrated`,
    body: 'Tap a 💧 after you drink to log it. Need another amount? Tap Custom.',
    target: 'quick',
  },
  {
    icon: '🫧',
    title: `Fill up ${name}`,
    body: `The orb fills toward your daily goal. Fall behind and ${name} gets thirsty, dries out, then faints. Past 150% they get waterlogged!`,
    target: 'orb',
  },
  {
    icon: '🎮',
    title: 'Level up',
    body: `Every sip earns XP to level up ${name}. Tap the bar to see the ranks.`,
    target: 'xp',
  },
  {
    icon: '📜',
    title: 'Daily quests',
    body: 'Clear the 3 daily quests for bonus XP.',
    target: 'quests',
  },
  {
    icon: '🗺️',
    title: 'Week map',
    body: 'Collect up to ★★★ a day and watch your week fill up.',
    target: 'map',
  },
  {
    icon: '💧',
    title: 'Sip log',
    body: 'See today’s sips here. Added one by mistake? Remove it.',
    target: 'log',
  },
  {
    icon: '🏅',
    title: 'Badges & shop',
    body: `Unlock badges as you go, then spend your coins in the shop on goodies for ${name}.`,
    target: 'nav',
  },
  {
    icon: '🔄',
    title: 'ml or sips',
    body: 'Tap here to count in ml or in sips, whichever feels natural.',
    target: 'unit',
  },
  {
    icon: '⚙️',
    title: 'Make it yours',
    body: 'Settings holds your goal, cup sizes, reminders and backups. You can replay this tour from there.',
    target: 'settings',
  },
  {
    icon: '🔀',
    title: 'Two apps in one',
    body: 'Tap Mizu or Budget at the top to switch between water and money.',
    target: 'title',
  },
];

type Step = { icon: string; title: string; body: string; install?: InstallMode; picker?: boolean; target?: string };

/** Last step, tailored to what this browser can do. None where installing isn't possible (e.g. Firefox). */
function installStep(mode: InstallMode | null, name: string): Step[] {
  if (mode === 'native')
    return [{ icon: '📲', title: 'Add to Home Screen', body: `One tap and KakiHome opens full screen like an app, works offline, and ${name} can remind you to drink.`, install: mode }];
  if (mode === 'android')
    return [{ icon: '📲', title: 'Add to Home Screen', body: 'Open full screen like an app, work offline, and get drink reminders. Three quick taps:', install: mode }];
  if (mode === 'ios')
    return [{ icon: '📲', title: 'Add to Home Screen', body: 'Open full screen like an app, work offline, and get drink reminders. iPhone needs three quick taps:', install: mode }];
  if (mode === 'mac-safari')
    return [{ icon: '📲', title: 'Add to your Dock', body: 'Open KakiHome like an app, right from your Dock:', install: mode }];
  return [];
}

type Rect = { top: number; left: number; width: number; height: number };
const PAD = 8;
const GAP = 14;

/** Rect of a data-tour element, padded; null when it's missing or hidden. Scrolls it into view first if needed. */
function measureTarget(id: string | undefined, scroll: boolean): Rect | null {
  if (!id) return null;
  const el = document.querySelector<HTMLElement>(`[data-tour="${id}"]`);
  if (!el) return null;
  let r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return null;
  if (scroll && (r.top < 0 || r.bottom > window.innerHeight)) {
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    r = el.getBoundingClientRect();
  }
  return { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 };
}

type Props = { open: boolean; onClose: () => void; settings: Settings; onChange: (patch: Partial<Settings>) => void };

export function Walkthrough({ open, onClose, settings, onChange }: Props) {
  const [i, setI] = useState(0);
  const [mode, setMode] = useState<InstallMode | null>(installMode);
  const [busy, setBusy] = useState(false);
  const name = petName(settings);
  const STEPS = [...baseSteps(name), ...installStep(mode, name)];
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const last = i === STEPS.length - 1;
  const targetId = STEPS[Math.min(i, STEPS.length - 1)]?.target;
  const [rect, setRect] = useState<Rect | null>(null);
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  const wrapRef = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(0);
  const [safe, setSafe] = useState({ top: 12, bottom: 12 });

  // After each render, read the card's real height and the wrap's padding (safe-area insets + 12px, resolved to px).
  useLayoutEffect(() => {
    const h = dialogRef.current?.offsetHeight ?? 0;
    if (h && h !== cardH) setCardH(h);
    const wrap = wrapRef.current;
    if (!wrap) return;
    const cs = getComputedStyle(wrap);
    const t = parseFloat(cs.paddingTop) || 12;
    const b = parseFloat(cs.paddingBottom) || 12;
    if (t !== safe.top || b !== safe.bottom) setSafe({ top: t, bottom: b });
  });

  const remeasure = useCallback(() => {
    setVp({ w: window.innerWidth, h: window.innerHeight });
    setRect(measureTarget(targetId, false));
  }, [targetId]);

  // Measure on step change (scrolling the target into view first), and again on resize / scroll.
  useEffect(() => {
    if (!open) return;
    setVp({ w: window.innerWidth, h: window.innerHeight });
    setRect(measureTarget(targetId, true));
    const t = window.setTimeout(remeasure, 350);
    window.addEventListener('resize', remeasure);
    window.addEventListener('scroll', remeasure, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', remeasure);
      window.removeEventListener('scroll', remeasure, true);
    };
  }, [open, targetId, remeasure]);

  // Chrome can fire beforeinstallprompt a few seconds after load: upgrade the last step when it does.
  useEffect(() => onInstallChange(() => setMode(installMode())), []);

  const finish = () => {
    markSeen();
    // They've just seen the install step: don't repeat it with the popup this visit (next visit asks again).
    if (STEPS[i]?.install) dismissInstall();
    onClose();
  };

  const install = async () => {
    setBusy(true);
    const outcome = await installNow();
    setBusy(false);
    if (outcome === 'unavailable') setMode(installMode());
    else finish();
  };

  let body: ReactNode = null;

  useEffect(() => {
    if (open) setI(0);
  }, [open]);

  // Move focus to the step title on open and on each step change.
  useEffect(() => {
    if (open) titleRef.current?.focus();
  }, [open, i]);

  // Restore focus to whatever had it before the dialog opened.
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    return () => prev?.focus?.();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish();
      } else if (e.key === 'Tab') {
        const els = dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled])');
        if (!els || els.length === 0) return;
        const first = els[0];
        const lastEl = els[els.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === titleRef.current)) {
          e.preventDefault();
          lastEl.focus();
        } else if (!e.shiftKey && active === lastEl) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose, i, STEPS.length]);

  if (!open) return null;
  const step = STEPS[Math.min(i, STEPS.length - 1)];
  if (step.install === 'ios') body = <IosSteps />;
  else if (step.install === 'android') body = <AndroidSteps />;
  else if (step.install === 'mac-safari') body = <MacSteps />;
  else if (step.picker) body = <PetPicker value={settings.pet} onChange={(pet) => onChange({ pet })} />;

  // Card goes on the preferred side (above when the hole is in the lower half), else the side where it fits,
  // else the roomier side, running over the hole's edge rather than scrolling inside itself.
  let cardStyle: CSSProperties | undefined;
  let place: 'above' | 'below' | 'center' = 'center';
  let overlap = false;
  if (rect) {
    const h = cardH || 260;
    const bottom = rect.top + rect.height;
    const roomAbove = rect.top - GAP - safe.top;
    const roomBelow = vp.h - safe.bottom - bottom - GAP;
    const lower = rect.top + rect.height / 2 > vp.h / 2;
    const [first, second] = lower ? (['above', 'below'] as const) : (['below', 'above'] as const);
    const fits = (side: 'above' | 'below') => (side === 'above' ? roomAbove : roomBelow) >= h;
    place = fits(first) ? first : fits(second) ? second : roomAbove > roomBelow ? 'above' : 'below';
    overlap = !fits(place);
    const top =
      place === 'above'
        ? Math.max(safe.top, rect.top - GAP - h)
        : Math.max(safe.top, Math.min(bottom + GAP, vp.h - safe.bottom - h));
    const cardW = Math.min(420, vp.w - 24);
    const ax = Math.max(28, Math.min(cardW - 28, rect.left + rect.width / 2 - (vp.w - cardW) / 2));
    cardStyle = { '--ax': `${ax}px`, top: `${top}px` } as CSSProperties;
  }

  return (
    <div className={`walk-wrap ${rect ? 'spot' : 'plain'}`} ref={wrapRef}>
      <div className="walk-block" aria-hidden="true" />
      {rect && (
        <div
          className="walk-hole"
          aria-hidden="true"
          style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
        />
      )}
      <div className={`walk-card place-${place}${overlap ? ' overlap' : ''}`} style={cardStyle} role="dialog" aria-modal="true" aria-labelledby="walk-title" ref={dialogRef}>
        {rect && <span className="walk-arrow" aria-hidden="true" />}
        <button className="walk-skip" onClick={finish}>
          Skip
        </button>
        <div className="walk-step" key={i}>
          <div className="walk-icon" aria-hidden="true">
            {step.icon}
          </div>
          <h2 id="walk-title" tabIndex={-1} ref={titleRef}>
            {step.title}
          </h2>
          <p className="muted">{step.body}</p>
          {body}
        </div>
        <div className="walk-dots" role="group" aria-label={`Step ${i + 1} of ${STEPS.length}`}>
          {STEPS.map((_, n) => (
            <span key={n} className={`walk-dot ${n === i ? 'on' : ''}`} aria-current={n === i ? 'step' : undefined} />
          ))}
        </div>
        <div className="walk-nav">
          {i > 0 && (
            <button className="ghost" onClick={() => setI(i - 1)}>
              Back
            </button>
          )}
          {step.install === 'native' ? (
            <button className="primary" onClick={install} disabled={busy}>
              Install KakiHome
            </button>
          ) : (
            <button className="primary" onClick={() => (last ? finish() : setI(i + 1))}>
              {last ? 'Done' : 'Next'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
