import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Orb, petBox } from './components/Orb';
import { WeekChart } from './components/WeekChart';
import { SettingsSheet } from './components/SettingsSheet';
import { Confetti } from './components/Confetti';
import { InstallPrompt } from './components/InstallPrompt';
import { Walkthrough, shouldAutoShowWalkthrough } from './components/Walkthrough';
import { Quests } from './components/Quests';
import { Coin, ShopSheet } from './components/ShopSheet';
import { AchievementsSheet } from './components/AchievementsSheet';
import { PanelSheet } from './components/PanelSheet';
import { BugReportSheet } from './components/BugReportSheet';
import { RanksSheet } from './components/RanksSheet';
import { LEVEL_COINS, progressFor, type Badge } from './lib/achievements';
import { balance, REVIVE_COST } from './lib/shop';
import { isRankUp, questsFor, weekMap, xpForDay } from './lib/game';
import { OVERFED_AT, dayKey, expectedShare, fmtAmount, inUnit, isRevived, lineFor, moodFor, REVIVED_LINE, totalFor, unitLabel, useStore, type Settings } from './lib/store';
import { disableReminders, enableReminders, fmtReminder, nextReminder, syncProgress, syncSettings } from './lib/reminders';
import { petName } from './lib/pets';
import { setLeftBadge } from './lib/badge';
import { initSound, playSfx, setMusicEnabled, setSfxEnabled } from './lib/sound';
import { TitleMenu } from './components/TitleMenu';
import type { HomeName } from './lib/home';

function useCountUp(target: number, ms = 700) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      const cur = Math.round(a + (target - a) * e);
      setV(cur);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      from.current = target;
    };
  }, [target, ms]);
  return v;
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

type Flying = { id: number; x: number; y: number; dx: number; dy: number };
type Popup = { id: number; xp: number };
type Toast = { id: number; badge: Badge };

/** What the shell passes in: the title is the home switcher. */
export type TitleMenuProps = { budgetSummary: string; onPick: (home: HomeName) => void; swapped: boolean };

/** `budgetCoins`: coins earned in KakiBudget. KakiHome has one wallet, so they're spent in this shop too. */
export default function App({ titleMenu, budgetCoins = 0 }: { titleMenu?: TitleMenuProps; budgetCoins?: number }) {
  const [state, dispatch] = useStore();
  const [today, setToday] = useState(dayKey());
  const [now, setNow] = useState(() => new Date()); // ticks so the pet reacts as you fall behind
  const [bump, setBump] = useState(0);
  const [splash, setSplash] = useState(0);
  const [party, setParty] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [achOpen, setAchOpen] = useState(false);
  const [panel, setPanel] = useState<null | 'quests' | 'map' | 'log'>(null);
  const [walk, setWalk] = useState(shouldAutoShowWalkthrough);
  const [custom, setCustom] = useState(false);
  const [bugOpen, setBugOpen] = useState(false);
  const [ranksOpen, setRanksOpen] = useState(false);
  const [customMl, setCustomMl] = useState(300);
  const [customGulps, setCustomGulps] = useState(5);
  const [flying, setFlying] = useState<Flying[]>([]);
  const orbRef = useRef<HTMLDivElement>(null);

  // Roll over at midnight.
  useEffect(() => {
    const tick = () => {
      setToday(dayKey());
      setNow(new Date());
    };
    const i = setInterval(tick, 30_000);
    const onVis = tick;
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(i);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const s = state.settings;
  const { goal } = s;

  // Sound: install the unlock + generic tap once, and keep the module in step with the settings.
  useEffect(() => initSound(), []);
  useEffect(() => setSfxEnabled(s.sfxEnabled), [s.sfxEnabled]);
  useEffect(() => setMusicEnabled(s.musicEnabled), [s.musicEnabled]);
  // Sheets whoosh open and closed.
  const anyOpen = sheet || shopOpen || achOpen || panel !== null || custom || bugOpen || ranksOpen;
  const wasOpen = useRef(anyOpen);
  useEffect(() => {
    if (anyOpen !== wasOpen.current) playSfx(anyOpen ? 'open' : 'close');
    wasOpen.current = anyOpen;
  }, [anyOpen]);

  const gulps = s.unit === 'gulps';
  const total = totalFor(state, today);
  const pct = total / goal;
  const expected = expectedShare(s, now); // where you should be by now in your day window
  const revived = isRevived(state, today, total);
  const mood = moodFor(pct, expected);
  const behind = Math.ceil(Math.max(0, expected * goal - total) / 10) * 10; // ml to catch up with the pace, rounded up
  const name = petName(s);
  const limit = goal * OVERFED_AT; // past this the pet faints from overeating
  const room = Math.max(0, limit - total);
  const shown = useCountUp(inUnit(total, s));
  const goalShown = inUnit(goal, s);
  // Quick-add buttons: always an amount in ml plus the label to show.
  const quick = gulps
    ? s.gulpCups.map((g) => ({ ml: g * s.gulpMl, label: `+${g} ${unitLabel(g, s)}` }))
    : s.cups.map((ml) => ({ ml, label: `+${ml} ml` }));
  const customAmountMl = gulps ? customGulps * s.gulpMl : customMl;
  const entries = [...(state.entries[today] ?? [])].reverse();

  // Game layer: all derived from the log, so undoing a drink undoes its XP too.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `today` re-runs it at midnight
  const prog = useMemo(() => progressFor(state), [state.entries, goal, today]);
  const { xp, level: lv, badges } = prog;
  const earned = prog.earned + budgetCoins;
  const coins = balance(earned, s.shop);
  const unlocked = badges.filter((b) => b.unlocked).map((b) => b.id).join(',');
  const quests = questsFor(state, today);
  const questsDone = quests.filter((q) => q.done).length;
  const unlockedCount = unlocked ? unlocked.split(',').length : 0;
  const stars = weekMap(state).reduce((n, d) => n + d.stars, 0);
  // "!" dots: a quest cleared or a badge unlocked since you last opened that sheet (per day for quests).
  const [seen, setSeen] = useState(() => ({ day: today, quests: questsDone, badges: unlockedCount }));
  const newQuest = (seen.day === today ? questsDone > seen.quests : questsDone > 0);
  const newBadge = unlockedCount > seen.badges;
  const openPanel = (p: 'quests' | 'map' | 'log') => {
    setPanel(p);
    if (p === 'quests') setSeen((x) => ({ ...x, day: today, quests: questsDone }));
  };
  const openAch = () => {
    setAchOpen(true);
    setSeen((x) => ({ ...x, badges: unlockedCount }));
  };
  const [popups, setPopups] = useState<Popup[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [levelUp, setLevelUp] = useState<number | null>(null);
  const prev = useRef({ xp, level: lv.level, unlocked });
  const lastDrinkAt = useRef(0);
  const fromDrink = useRef(false); // only celebrate XP and badges from logging, not from a restored backup
  // Runs on every log change (state.entries), so a drink that earns nothing still clears fromDrink.
  useEffect(() => {
    const gained = xp - prev.current.xp;
    const leveled = lv.level > prev.current.level;
    const before = new Set(prev.current.unlocked.split(','));
    const fresh = badges.filter((b) => b.unlocked && !before.has(b.id));
    const celebrate = fromDrink.current;
    fromDrink.current = false;
    prev.current = { xp, level: lv.level, unlocked };
    if (!celebrate) return;
    fresh.forEach((badge, i) => {
      const id = Date.now() + i;
      setTimeout(() => setToasts((t) => [...t, { id, badge }]), 600 + i * 400);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200 + i * 400);
    });
    if (fresh.length) {
      navigator.vibrate?.([15, 40, 15]);
      playSfx('achievement', 0.6);
    }
    if (gained > 0) {
      const id = Date.now();
      setPopups((p) => [...p, { id, xp: gained }]);
      setTimeout(() => setPopups((p) => p.filter((x) => x.id !== id)), 1300);
    }
    if (leveled) {
      setLevelUp(lv.level);
      setParty((p) => p + 1);
      navigator.vibrate?.([20, 60, 20]);
      playSfx('levelUp', 0.35);
    }
  }, [xp, lv.level, unlocked, state.entries]);

  // Quests cleared by a drink, and coins that rolled in with them.
  const prevQuests = useRef(questsDone);
  const prevCoins = useRef(coins);
  useEffect(() => {
    const recent = Date.now() - lastDrinkAt.current < 1500;
    if (recent && questsDone > prevQuests.current) playSfx('questDone', 0.25);
    if (recent && coins > prevCoins.current) playSfx('coin', 0.15);
    prevQuests.current = questsDone;
    prevCoins.current = coins;
  }, [questsDone, coins]);

  // Keep server in sync so reminders stop once the goal is reached.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (state.settings.remind) void syncProgress({ date: today, total, goal, gulp_ml: gulpMlFor(s) })?.then(refreshNext);
  }, [total, goal, today, state.settings.remind, s.unit, s.gulpMl]);

  // Next reminder chip: asked from the server, which alone knows when it last pinged us.
  const [nextAt, setNextAt] = useState<number | null>(null);
  const remindOn = s.remind;
  const refreshNext = useCallback(async () => setNextAt(remindOn ? await nextReminder() : null), [remindOn]);
  useEffect(() => {
    void refreshNext();
    const i = setInterval(refreshNext, 120_000);
    const onVis = () => document.visibilityState === 'visible' && void refreshNext();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(i);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [refreshNext]);
  // Changed hours or interval: the server hears about it via syncSettings, so ask again a moment later.
  useEffect(() => {
    const t = setTimeout(refreshNext, 1200);
    return () => clearTimeout(t);
  }, [s.start, s.end, s.interval, refreshNext]);

  // App icon badge: amount left today in the chosen unit; cleared once the goal is hit.
  const leftForBadge = inUnit(Math.max(0, goal - total), s, true);
  useEffect(() => setLeftBadge(leftForBadge), [leftForBadge]);

  const add = useCallback(
    (ml: number, from?: HTMLElement | null) => {
      const prevPct = total / goal;
      const orb = orbRef.current?.getBoundingClientRect();
      const btn = from?.getBoundingClientRect();
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const land = () => {
        fromDrink.current = true;
        dispatch({ type: 'add', ml, day: today });
        setBump((b) => b + 1);
        setSplash((s) => s + 1);
        navigator.vibrate?.(12);
        lastDrinkAt.current = Date.now();
        playSfx('sip');
        if (prevPct < 1 && (total + ml) / goal >= 1) {
          setTimeout(() => setParty((p) => p + 1), 350);
          playSfx('goal', 0.35);
        }
      };
      if (orb && btn && !reduce) {
        playSfx('tap');
        const id = Date.now();
        const x = btn.left + btn.width / 2;
        const y = btn.top + btn.height / 2;
        setFlying((f) => [...f, { id, x, y, dx: orb.left + orb.width / 2 - x, dy: orb.top + orb.height * 0.3 - y }]);
        setTimeout(() => {
          setFlying((f) => f.filter((d) => d.id !== id));
          land();
        }, 520);
      } else land();
    },
    [dispatch, goal, today, total],
  );

  const canRevive = coins >= REVIVE_COST;
  // Put the count (and Revive) in the bigger free space above or below the pet, so it never covers its face.
  const countSpot = useMemo(() => {
    const pb = petBox(pct);
    const above = { top: 26, bottom: pb.top - 4 }; // inside the rim (orb coords, 300 tall)
    const below = { top: pb.bottom + 4, bottom: 270 }; // the rim curves in near the bottom
    const r = below.bottom - below.top >= above.bottom - above.top ? below : above;
    return { top: `${(r.top / 300) * 100}%`, height: `${((r.bottom - r.top) / 300) * 100}%` };
  }, [pct]);
  const revive = () => {
    if (!canRevive) return;
    changeSettings({ shop: { ...s.shop, spent: s.shop.spent + REVIVE_COST } });
    dispatch({ type: 'revive', day: today, goal, xp: xpForDay(state, today), quests: quests.filter((q) => q.done).length });
    setParty((p) => p + 1);
    navigator.vibrate?.([20, 60, 20]);
    playSfx('levelUp', 0.35);
  };

  const changeSettings = (patch: Partial<Settings>) => {
    dispatch({ type: 'settings', patch });
    const next = { ...state.settings, ...patch };
    if (next.remind && ('start' in patch || 'end' in patch || 'interval' in patch || 'goal' in patch || 'unit' in patch || 'gulpMl' in patch)) {
      syncSettings(next, { date: today, total, goal: next.goal, gulp_ml: gulpMlFor(next) });
    }
  };

  // Push reminders speak as the pet: tell the server when it changes. Debounced, since the name is typed live.
  const petSynced = useRef(`${s.pet}|${name}`);
  useEffect(() => {
    const key = `${s.pet}|${name}`;
    if (!s.remind || key === petSynced.current) return;
    const t = setTimeout(() => {
      petSynced.current = key;
      syncSettings(s, { date: today, total, goal, gulp_ml: gulpMlFor(s) });
    }, 800);
    return () => clearTimeout(t);
  }, [s.pet, name, s.remind]);

  const toggleRemind = async (on: boolean): Promise<string | null> => {
    if (!on) {
      await disableReminders();
      dispatch({ type: 'settings', patch: { remind: false } });
      return 'Reminders off.';
    }
    const r = await enableReminders(state.settings, { date: today, total, goal, gulp_ml: gulpMlFor(s) });
    if (r.ok) {
      dispatch({ type: 'settings', patch: { remind: true } });
      return `Reminders on! ${name} will nudge you when you fall behind.`;
    }
    switch (r.reason) {
      case 'install':
        return 'Add KakiHome to your Home Screen first, then turn reminders on from there.';
      case 'denied':
        return 'Notifications are blocked. Allow them for KakiHome in Settings → Notifications.';
      case 'unsupported':
        return 'This browser can’t receive push notifications.';
      default:
        return 'Couldn’t reach the reminder server. Try again in a moment.';
    }
  };

  return (
    <div className={`app mood-${mood}`}>
      <div className="sky" aria-hidden="true">
        <span className="glint g1" />
        <span className="glint g2" />
        <span className="glint g3" />
      </div>

      <header className="top">
        <div className="brand" data-tour="title">
          <TitleMenu
            current="mizu"
            summaries={{ mizu: `${inUnit(total, s).toLocaleString()} / ${goalShown.toLocaleString()} ${unitLabel(goalShown, s)}`, budget: titleMenu?.budgetSummary }}
            onPick={titleMenu?.onPick}
            swapped={titleMenu?.swapped}
          />
        </div>
        <div className="top-actions">
          <button
              data-tour="unit"
              className="icon-btn unit-btn"
              onClick={() => changeSettings({ unit: gulps ? 'ml' : 'gulps' })}
              aria-label={gulps ? 'Count in ml' : 'Count in sips'}
            >
              <svg key={s.unit} className="unit-ico" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                {gulps ? (
                  <path d="M12 3.5C9 7.5 6.5 10.6 6.5 14a5.5 5.5 0 0 0 11 0c0-3.4-2.5-6.5-5.5-10.5z" />
                ) : (
                  <>
                    <path d="M6 3h12l-1.4 16.2a2 2 0 0 1-2 1.8H9.4a2 2 0 0 1-2-1.8z" />
                    <path d="M7.6 8h3.4M8 12h2.4M8.3 16h2.7" />
                  </>
                )}
              </svg>
            </button>
          <button className="icon-btn bug-btn" onClick={() => setBugOpen(true)} aria-label="Report a bug" aria-haspopup="dialog">
            <span aria-hidden="true">🐞</span>
          </button>
          <button className="icon-btn" onClick={() => setSheet(true)} aria-label="Settings" data-tour="settings">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
            </svg>
          </button>
        </div>
      </header>

      <nav className="game-nav" data-tour="nav" aria-label="Game menu">
        <button className="nav-btn" data-tour="quests" onClick={() => openPanel('quests')}>
          {newQuest && <span className="nav-dot" aria-label="new">!</span>}
          <span className="nav-ico">📜</span>
          <span className="nav-label">Quests</span>
          <span className="nav-badge">{questsDone}/{quests.length}</span>
        </button>
        <button className="nav-btn" data-tour="map" onClick={() => openPanel('map')}>
          <span className="nav-ico">🗺️</span>
          <span className="nav-label">Map</span>
          <span className="nav-badge">⭐{stars}/21</span>
        </button>
        <button className="nav-btn" data-tour="log" onClick={() => openPanel('log')}>
          <span className="nav-ico">💧</span>
          <span className="nav-label">Log</span>
          <span className="nav-badge">{entries.length} today</span>
        </button>
        <button className="nav-btn" data-tour="badges" onClick={openAch}>
          {newBadge && <span className="nav-dot" aria-label="new">!</span>}
          <span className="nav-ico">🏅</span>
          <span className="nav-label">Badges</span>
          <span className="nav-badge">{unlockedCount}/{badges.length}</span>
        </button>
        <button className="nav-btn" data-tour="shop" onClick={() => setShopOpen(true)} aria-label={`Shop, ${coins} coins`}>
          <span className="nav-ico">🛍️</span>
          <span className="nav-label">Shop</span>
          <span className="nav-badge nav-coins" key={coins}><Coin small />{shortNum(coins)}</span>
        </button>
      </nav>

      <main>
        <section className="hero">
          <div className="bubble-say" key={`${mood}-${bump}`}>
            {entries.length === 1 && (mood === 'sleepy' || mood === 'meh') ? 'I’m alive!! Thank you for the water 💧' : revived && pct >= 1 ? REVIVED_LINE.replace('{name}', name) : lineFor(mood, bump, name)}
          </div>
          <div className="orb-wrap" ref={orbRef} data-tour="orb">
            <Orb pct={pct} mood={mood} pet={s.pet} bump={bump} splash={splash} wear={s.shop.wear} tank={s.shop.tank} />
            {nextAt !== null && (
              <button
                className="remind-chip"
                onClick={() => setSheet(true)}
                aria-label={`Next reminder ${new Date(nextAt).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}. Open settings`}
              >
                <span aria-hidden="true">🔔</span>
                {fmtReminder(nextAt, now)}
              </button>
            )}
            <div className="tank-center" style={countSpot}>
              <div className="readout">
                <span className="big">{shown.toLocaleString()}</span>
                <span className="of">/ {goalShown.toLocaleString()} {unitLabel(goalShown, s)}</span>
              </div>
              {mood !== 'overfed' && (
                <div className="progress" aria-hidden="true">
                  <div className="progress-fill" style={{ width: `${Math.min(100, pct * 100)}%` }} />
                </div>
              )}
              {mood === 'overfed' && (
                <button className="revive-btn" data-sfx="none" onClick={revive} disabled={!canRevive}>
                  💫 Revive {name}
                  <small>
                    {canRevive ? <>{REVIVE_COST} <Coin small /></> : <>Need {REVIVE_COST - coins} more <Coin small /></>}
                  </small>
                </button>
              )}
            </div>
            {popups.map((p) => (
              <span key={p.id} className="xp-pop" aria-hidden="true">
                +{p.xp} XP
              </span>
            ))}
          </div>
          <div
            data-tour="xp"
            className="hud hud-top hud-under hud-tap"
            role="button"
            tabIndex={0}
            aria-haspopup="dialog"
            aria-label={`${name}, level ${lv.level} ${lv.rank}, ${lv.into} of ${lv.need} XP. Show ranks`}
            onClick={() => setRanksOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setRanksOpen(true);
              }
            }}
          >
            <span className="lv-badge" key={lv.level}>
              <small>LV</small>
              {lv.level}
            </span>
            <div className="hud-xp">
              <div className="hud-row">
                <b>
                  {name}
                  <em> · {lv.rank}</em>
                </b>
                <span>
                  {lv.into}/{lv.need} XP
                </span>
              </div>
              <div className="xp-bar" aria-hidden="true">
                <div className="xp-fill" style={{ width: `${(lv.into / lv.need) * 100}%` }} />
              </div>
            </div>
          </div>
          <p className={`sub ${mood === 'stuffed' || mood === 'thirsty' ? 'warn' : mood === 'overfed' || mood === 'parched' ? 'bad' : ''}`}>
            {mood === 'overfed'
              ? `${name} drank too much and is waterlogged 🤢 ${canRevive ? `Revive for ${REVIVE_COST} coins, or they’ll` : 'They’ll'} recover tomorrow.`
              : mood === 'parched'
                ? `${name} is drying out! Drink ${fmtAmount(behind, s, true)} to catch up 🥵`
              : mood === 'thirsty'
                ? `${name} is thirsty. ${fmtAmount(behind, s, true)} behind schedule 💦`
              : mood === 'stuffed'
                ? `${name} is stuffed! More than ${fmtAmount(room, s)} and they’ll faint 😵`
                : pct >= 1
                  ? `Goal reached — ${name} is glowing! ✨ Stop before ${fmtAmount(limit, s)}.`
                  : `${fmtAmount(Math.max(0, goal - total), s, true)} to go`}
          </p>
        </section>

        <section className="quick" data-tour="quick">
          {quick.map((q, i) => (
            <button
              key={i}
              className="cup"
              data-sfx="none"
              onClick={(e) => add(q.ml, e.currentTarget)}
              aria-label={`Drink ${q.label}`}
            >
              <DropIcon size={i} />
              <span>{q.label}</span>
            </button>
          ))}
          <button className="cup cup-custom" onClick={() => setCustom(true)} aria-haspopup="dialog">
            <span className="plus">＋</span>
            <span>Custom</span>
          </button>
        </section>


      </main>

      {flying.map((f) => (
        <span
          key={f.id}
          className="fly-drop"
          style={{ left: f.x, top: f.y, ['--dx' as string]: `${f.dx}px`, ['--dy' as string]: `${f.dy}px` }}
        />
      ))}

      <Confetti fire={party} />

      {levelUp !== null && (
        <div className="levelup" role="alertdialog" aria-label={`Level up! You reached level ${levelUp}`} onClick={() => setLevelUp(null)}>
          <div className="levelup-card">
            <p className="levelup-kicker">LEVEL UP!</p>
            <p className="levelup-num">{levelUp}</p>
            <p className="levelup-rank">
              {isRankUp(levelUp) ? `New rank unlocked: ${lv.rank}! 🎖️` : `${name} is getting stronger. Keep the waves coming 🌊`}
            </p>
            <p className="levelup-coins">
              +{LEVEL_COINS} <Coin /> for the shop
            </p>
            <button className="primary" onClick={() => setLevelUp(null)}>
              Yay!
            </button>
          </div>
        </div>
      )}

      {toasts.length > 0 && (
        <div className="toasts" aria-live="polite">
          {toasts.map((t) => (
            <button
              key={t.id}
              className="toast"
              onClick={() => {
                setToasts((x) => x.filter((y) => y.id !== t.id));
                openAch();
              }}
            >
              <span className="toast-medal">{t.badge.icon}</span>
              <span className="toast-text">
                <small>Achievement unlocked!</small>
                <b>{t.badge.title}</b>
              </span>
              <span className="toast-coins">
                +{t.badge.coins} <Coin small />
              </span>
            </button>
          ))}
        </div>
      )}

      <PanelSheet open={custom} onClose={() => setCustom(false)} label="Custom amount">
        <section className="card panel custom-sheet">
          <div className="panel-head">
            <h3>💧 Custom amount</h3>
          </div>
          <p className="custom-amount">
            {gulps ? (
              <>
                {customGulps} <small>{unitLabel(customGulps, s)}</small>
              </>
            ) : (
              <>
                {customMl} <small>ml</small>
              </>
            )}
          </p>
          {gulps ? (
            <input
              type="range"
              min={1}
              max={30}
              step={1}
              value={customGulps}
              onChange={(e) => setCustomGulps(Number(e.target.value))}
              aria-label="Custom number of sips"
            />
          ) : (
            <input
              type="range"
              min={50}
              max={1000}
              step={25}
              value={customMl}
              onChange={(e) => setCustomMl(Number(e.target.value))}
              aria-label="Custom amount"
            />
          )}
          <button
            className="primary"
            data-sfx="none"
            onClick={(e) => {
              add(customAmountMl, e.currentTarget);
              setCustom(false);
            }}
          >
            Add {gulps ? `${customGulps} ${unitLabel(customGulps, s)}` : `${customMl} ml`}
          </button>
        </section>
      </PanelSheet>
      <PanelSheet open={panel === 'quests'} onClose={() => setPanel(null)} label="Daily quests">
        <Quests quests={quests} name={name} />
      </PanelSheet>
      <PanelSheet open={panel === 'map'} onClose={() => setPanel(null)} label="Week map">
        <WeekChart state={state} />
      </PanelSheet>
      <PanelSheet open={panel === 'log'} onClose={() => setPanel(null)} label="Sip log">
        <section className="card panel log">
          <div className="panel-head">
            <h3>💧 Sip log</h3>
            {entries.length > 0 && <span className="pill">{entries.length} today</span>}
          </div>
          {entries.length === 0 ? (
            <p className="empty">No water yet today… {name} is drying out! Tap a glass to revive them.</p>
          ) : (
            <ul>
              {entries.map((e) => (
                <li key={e.id}>
                  <span className="drop">💧</span>
                  <span className="ml">{fmtAmount(e.ml, s)}</span>
                  <span className="time">{timeFmt.format(e.t)}</span>
                  <button className="x" onClick={() => {
                      dispatch({ type: 'remove', id: e.id, day: today });
                      playSfx('undo');
                    }} aria-label="Remove">
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </PanelSheet>

      <ShopSheet
        open={shopOpen}
        onClose={() => setShopOpen(false)}
        shop={s.shop}
        pet={s.pet}
        name={name}
        level={lv.level}
        earned={earned}
        onChange={(shop) => changeSettings({ shop })}
      />
      <AchievementsSheet open={achOpen} onClose={() => setAchOpen(false)} badges={badges} coins={coins} />

      <BugReportSheet open={bugOpen} onClose={() => setBugOpen(false)} />
      <RanksSheet open={ranksOpen} onClose={() => setRanksOpen(false)} level={lv.level} xp={xp} />
      <InstallPrompt hold={walk} name={name} />
      <Walkthrough open={walk} onClose={() => setWalk(false)} settings={s} onChange={changeSettings} />

      <SettingsSheet
        open={sheet}
        settings={state.settings}
        onClose={() => setSheet(false)}
        onChange={changeSettings}
        onToggleRemind={toggleRemind}
        onReplayWalkthrough={() => {
          setSheet(false);
          setWalk(true);
        }}
        onReset={() => {
          disableReminders();
          dispatch({ type: 'reset' });
        }}
      />
    </div>
  );
}

/** Compact count for the tiny top-row badges: 999, 1.2k, 12k. */
function shortNum(n: number): string {
  if (n < 1000) return String(n);
  return n < 10000 ? `${(Math.floor(n / 100) / 10).toString()}k` : `${Math.floor(n / 1000)}k`;
}

/** Gulp size the reminder server should count in, or 0 to keep it in ml. */
function gulpMlFor(s: Settings): number {
  return s.unit === 'gulps' ? s.gulpMl : 0;
}

/** Droplets that grow with the amount: a small drop, a big drop, then a splash of three. */
function DropIcon({ size }: { size: number }) {
  const drop = (x: number, y: number, r: number, k: number) => (
    <g key={k}>
      <path
        d={`M${x} ${y - r * 1.7} C ${x + r * 0.9} ${y - r * 0.6} ${x + r} ${y - r * 0.2} ${x + r} ${y + r * 0.2} A ${r} ${r} 0 1 1 ${x - r} ${y + r * 0.2} C ${x - r} ${y - r * 0.2} ${x - r * 0.9} ${y - r * 0.6} ${x} ${y - r * 1.7} Z`}
        fill="#3fb6ff"
        stroke="#1b1653"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <ellipse cx={x - r * 0.38} cy={y - r * 0.05} rx={r * 0.22} ry={r * 0.36} fill="#fff" opacity="0.85" />
    </g>
  );
  const drops =
    size <= 0 ? [drop(16, 26, 7, 0)]
    : size === 1 ? [drop(16, 24, 10, 0)]
    : [drop(9, 28, 6.5, 0), drop(23, 28, 6.5, 1), drop(16, 17, 8, 2)];
  return (
    <svg className="drop-ico" viewBox="0 0 32 40" width="34" height="42" aria-hidden="true">
      {drops}
    </svg>
  );
}
