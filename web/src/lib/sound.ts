/**
 * Sound for KakiMizu: every effect and the background music is synthesized with the Web Audio API.
 * No audio files. All calls are safe no-ops when audio is unsupported or locked.
 */

export type SfxName =
  | 'tap' | 'sip' | 'undo' | 'open' | 'close' | 'coin' | 'buy' | 'levelUp'
  | 'achievement' | 'questDone' | 'goal' | 'error' | 'toggle';

const SFX_LEVEL = 0.4;
const MUSIC_LEVEL = 0.08;

let ctx: AudioContext | null = null;
let sfxBus: GainNode | null = null;
let musicBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

let sfxOn = true;
let musicOn = true;
let unlocked = false; // a user gesture has happened
let stale = false; // came back from the background: iOS may have left the context stuck 'interrupted'

function getCtx(): AudioContext | null {
  if (ctx) return ctx;
  try {
    const AC: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    sfxBus = ctx.createGain();
    sfxBus.gain.value = SFX_LEVEL;
    musicBus = ctx.createGain();
    musicBus.gain.value = 0;
    sfxBus.connect(ctx.destination);
    musicBus.connect(ctx.destination);
  } catch {
    ctx = null;
  }
  return ctx;
}

/** Resume the shared context. Must be called from a user gesture on iOS. */
export function unlockAudio() {
  try {
    // After a trip to the background WebKit can leave the context 'interrupted' for good, and resume()
    // never brings it back. Inside a gesture we can simply swap in a fresh context instead.
    if (stale && ctx && ctx.state !== 'running') resetCtx();
    stale = false;
    const c = getCtx();
    if (!c) return;
    if (c.state !== 'running') void c.resume().catch(() => {});
    // resume() alone isn't always enough on iOS: a node has to start inside the gesture itself.
    // Every button but Sip plays its sound a tick later, so we start one silent sample here.
    const src = c.createBufferSource();
    src.buffer = c.createBuffer(1, 1, 22050);
    src.connect(c.destination);
    src.start(0);
    unlocked = true;
    syncMusic(); // no-op while the music is already running
  } catch {
    /* ignore */
  }
}

/** Drop the current context and everything tied to its clock; the next getCtx() builds a new one. */
function resetCtx() {
  musicRunning = false;
  musicSrc = null; // it belonged to the old context, which is closed below
  const old = ctx;
  ctx = sfxBus = musicBus = null;
  noiseBuf = null;
  for (const k of Object.keys(lastAt) as SfxName[]) delete lastAt[k];
  bigFreeAt = 0;
  void old?.close().catch(() => {});
}

// ---------------------------------------------------------------- building blocks

type ToneOpts = { type?: OscillatorType; vol?: number; attack?: number; to?: number; dest?: AudioNode; lp?: number };

/** One enveloped oscillator, optionally gliding from `f` to `opts.to`. */
function tone(f: number, t: number, dur: number, o: ToneOpts = {}) {
  const c = ctx;
  if (!c) return;
  const { type = 'sine', vol = 0.5, attack = 0.005, to, dest = sfxBus!, lp } = o;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let out: AudioNode = g;
  osc.connect(g);
  if (lp) {
    const fl = c.createBiquadFilter();
    fl.type = 'lowpass';
    fl.frequency.value = lp;
    g.connect(fl);
    out = fl;
  }
  out.connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

/** Short burst of filtered noise (water). */
function swish(t: number, dur: number, f0: number, f1: number, vol: number, q = 1.2) {
  const c = ctx;
  if (!c) return;
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const fl = c.createBiquadFilter();
  fl.type = 'bandpass';
  fl.Q.value = q;
  fl.frequency.setValueAtTime(f0, t);
  fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + dur * 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(fl);
  fl.connect(g);
  g.connect(sfxBus!);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.05);
}

/** A bubble: a sine whose pitch swoops up quickly. */
function bloop(t: number, f: number, dur = 0.09, vol = 0.5) {
  tone(f * 0.8, t, dur, { to: f * 1.45, vol, attack: 0.008 });
}

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const jit = (amt: number) => 1 + (Math.random() * 2 - 1) * amt;

// ---------------------------------------------------------------- sound effects

const SFX: Record<SfxName, (t: number) => void> = {
  tap: (t) => {
    tone(520, t, 0.07, { to: 700, vol: 0.28, type: 'triangle' });
  },
  sip: (t) => {
    // Two or three quick descending bubbles over a little splash of water.
    swish(t, 0.16, 1800, 700, 0.12);
    const n = Math.random() < 0.5 ? 2 : 3;
    let f = 620 * jit(0.12);
    for (let i = 0; i < n; i++) {
      bloop(t + i * 0.075 + 0.01, f, 0.1, 0.42 - i * 0.08);
      f *= 0.78 * jit(0.05);
    }
  },
  undo: (t) => {
    tone(480, t, 0.12, { to: 240, vol: 0.3, type: 'triangle' });
    tone(360, t + 0.07, 0.12, { to: 180, vol: 0.22, type: 'triangle' });
  },
  open: (t) => {
    swish(t, 0.22, 400, 1800, 0.1, 0.8);
    tone(420, t, 0.14, { to: 760, vol: 0.2, type: 'triangle' });
  },
  close: (t) => {
    swish(t, 0.18, 1600, 350, 0.08, 0.8);
    tone(620, t, 0.12, { to: 340, vol: 0.18, type: 'triangle' });
  },
  coin: (t) => {
    tone(1318, t, 0.07, { vol: 0.22, type: 'square', lp: 4000 });
    tone(1760, t + 0.07, 0.22, { vol: 0.22, type: 'square', lp: 4000 });
  },
  buy: (t) => {
    SFX.coin(t);
    tone(1046, t + 0.18, 0.14, { vol: 0.25, type: 'triangle' });
    tone(1568, t + 0.26, 0.3, { vol: 0.28, type: 'triangle' });
  },
  levelUp: (t) => {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      tone(f, t + i * 0.09, 0.3, { vol: 0.28, type: 'triangle' });
      tone(f * 2, t + i * 0.09, 0.2, { vol: 0.06 });
    });
    [523.25, 659.25, 783.99, 1046.5].forEach((f) => tone(f, t + 0.5, 0.7, { vol: 0.14, type: 'triangle', attack: 0.02 }));
  },
  achievement: (t) => {
    [1318.5, 1760, 2093, 2637].forEach((f, i) => {
      tone(f, t + i * 0.07, 0.45, { vol: 0.2 });
      tone(f * 1.003, t + i * 0.07, 0.45, { vol: 0.1 });
    });
  },
  questDone: (t) => {
    tone(784, t, 0.12, { vol: 0.28, type: 'triangle' });
    tone(1046.5, t + 0.1, 0.12, { vol: 0.28, type: 'triangle' });
    tone(1318.5, t + 0.2, 0.35, { vol: 0.3, type: 'triangle' });
  },
  goal: (t) => {
    const seq = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5, 1568];
    seq.forEach((f, i) => tone(f, t + i * 0.1, 0.28, { vol: 0.26, type: 'triangle' }));
    [1046.5, 1318.5, 1568].forEach((f) => tone(f, t + 0.85, 1.0, { vol: 0.14, attack: 0.03 }));
    for (let i = 0; i < 6; i++) bloop(t + 0.1 + i * 0.13, 900 * jit(0.4), 0.08, 0.14);
  },
  error: (t) => {
    tone(220, t, 0.12, { vol: 0.28, type: 'square', lp: 900 });
    tone(165, t + 0.11, 0.2, { vol: 0.28, type: 'square', lp: 900 });
  },
  toggle: (t) => {
    tone(660, t, 0.05, { vol: 0.25, type: 'triangle' });
    tone(990, t + 0.05, 0.08, { vol: 0.25, type: 'triangle' });
  },
};

/** Minimum gap between repeats of the same sound (seconds). */
const MIN_GAP: Partial<Record<SfxName, number>> = { tap: 0.05, sip: 0.12, coin: 0.1, open: 0.2, close: 0.2 };
/** Big celebrations queue behind each other instead of piling up. */
const BIG: Partial<Record<SfxName, number>> = { levelUp: 1.3, goal: 1.9, achievement: 0.9, questDone: 0.8 };

const lastAt: Partial<Record<SfxName, number>> = {};
let bigFreeAt = 0;
let lastSpecific = 0; // ms timestamp of the last non-tap sound, so the generic tap can stay quiet

export function playSfx(name: SfxName, delay = 0) {
  try {
    if (!sfxOn || !unlocked) return;
    const c = getCtx();
    if (!c || c.state === 'closed') return;
    if (c.state !== 'running') void c.resume().catch(() => {});
    const now = c.currentTime;
    let t = now + delay;
    if (now - (lastAt[name] ?? -9) < (MIN_GAP[name] ?? 0.03)) return;
    const len = BIG[name];
    if (len) {
      t = Math.max(t, bigFreeAt);
      if (t - now > 6) return;
      bigFreeAt = t + len;
    }
    lastAt[name] = now;
    if (name !== 'tap') lastSpecific = performance.now();
    SFX[name](t);
  } catch {
    /* audio must never break the app */
  }
}

// ---------------------------------------------------------------- background music

const BPM = 86;
const STEP = 60 / BPM / 2; // one eighth note

/** C major pentatonic, two octaves + a bit: index → MIDI. */
const PENT = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81];
/** One chord per bar: C, Am, F, G (bass root, pad triad). */
const CHORDS = [
  { bass: 36, pad: [55, 60, 64, 71] },
  { bass: 33, pad: [57, 60, 64, 67] },
  { bass: 41, pad: [53, 60, 64, 69] },
  { bass: 43, pad: [55, 59, 62, 69] },
];
// Eight eighth-note slots per bar; -1 = rest, otherwise an index into PENT.
const PHRASE_A = [
  [5, -1, 4, -1, 3, -1, 2, -1],
  [4, -1, -1, 3, 4, -1, -1, -1],
  [2, -1, 3, -1, 4, -1, 3, -1],
  [2, -1, -1, -1, 1, -1, 0, -1],
];
const PHRASE_A2 = [
  [5, -1, 4, -1, 3, -1, 4, -1],
  [5, -1, -1, 4, 3, -1, -1, 2],
  [2, -1, 3, -1, 4, -1, 5, -1],
  [3, -1, 2, -1, 1, -1, -1, -1],
];
const PHRASE_B = [
  [7, -1, -1, 5, -1, 4, -1, -1],
  [5, -1, 4, -1, 3, -1, -1, 4],
  [5, -1, -1, 4, 3, -1, 2, -1],
  [3, -1, 2, -1, 1, -1, -1, -1],
];
const PHRASE_A3 = [
  [-1, -1, 4, -1, 3, -1, 2, -1],
  [4, -1, -1, 3, 4, -1, 6, -1],
  [5, -1, 4, -1, 3, -1, -1, -1],
  [2, -1, 1, -1, 0, -1, -1, -1],
];
const SONG = [PHRASE_A, PHRASE_A2, PHRASE_B, PHRASE_A3]; // 16 bars
const BAR_STEPS = 8;
const SONG_STEPS = SONG.length * 4 * BAR_STEPS;

let musicRunning = false;
let musicSrc: AudioBufferSourceNode | null = null;
let songPos = 0; // seconds into the loop where the music paused, so it carries on from there
let songStartedAt = 0; // ctx time that corresponds to the loop's start for the playing source
let songRender: Promise<AudioBuffer | null> | null = null;

function scheduleStep(s: number, t: number) {
  const bar = Math.floor(s / BAR_STEPS);
  const pos = s % BAR_STEPS;
  const phrase = SONG[Math.floor(bar / 4) % SONG.length];
  const chord = CHORDS[bar % 4];
  const bus = musicBus!;

  if (pos === 0) {
    // Soft pad swells under the whole bar.
    const len = BAR_STEPS * STEP;
    for (const m of chord.pad) {
      tone(mtof(m), t, len + 0.5, { vol: 0.07, attack: 0.5, dest: bus, lp: 1400 });
      tone(mtof(m) * 1.004, t, len + 0.5, { vol: 0.04, attack: 0.6, dest: bus, type: 'triangle', lp: 900 });
    }
    tone(mtof(chord.bass), t, STEP * 3.6, { vol: 0.34, attack: 0.02, dest: bus, lp: 400 });
  }
  if (pos === 4) tone(mtof(chord.bass + 7), t, STEP * 2.6, { vol: 0.2, attack: 0.02, dest: bus, lp: 400 });

  const n = phrase[bar % 4][pos];
  if (n >= 0) {
    const f = mtof(PENT[n]);
    const v = 0.28 + (pos === 0 ? 0.08 : 0) + Math.random() * 0.04;
    // Marimba-ish pluck: a quick-decaying sine plus a bright, very short overtone.
    tone(f, t, 0.55, { vol: v, attack: 0.004, dest: bus, lp: 3000 });
    tone(f * 4, t, 0.07, { vol: v * 0.25, attack: 0.002, dest: bus });
    // Sparkle: in the last phrase, the long notes echo an octave up.
    if (Math.floor(bar / 4) === 3 && pos % 4 === 0) tone(f * 2, t + STEP, 0.4, { vol: v * 0.22, attack: 0.004, dest: bus, lp: 3500 });
  }
  // Light bubble ticks on the off-beats, now and then.
  if (pos % 2 === 1 && Math.random() < 0.18) {
    const f = mtof(PENT[5 + Math.floor(Math.random() * 5)]) * 2;
    tone(f * 0.85, t, 0.06, { to: f * 1.3, vol: 0.1, attack: 0.004, dest: bus, lp: 4000 });
  }
}

/**
 * Render the whole 16-bar song once into a buffer (a few hundred ms, off the main thread), then loop it.
 * Live scheduling woke a timer every 25ms and built dozens of oscillators a second for as long as music
 * played, which kept the phone's CPU busy and warm. The little random touches get frozen into one take.
 */
function renderSong(rate: number): Promise<AudioBuffer | null> {
  if (songRender) return songRender;
  const OAC: typeof OfflineAudioContext | undefined =
    window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!OAC) return Promise.resolve(null);
  const songLen = SONG_STEPS * STEP;
  const tail = 2.5; // pads and plucks ring past the last step; folded back onto the start so the loop is seamless
  const loopFrames = Math.round(songLen * rate);
  const off = new OAC(2, loopFrames + Math.ceil(tail * rate), rate);
  const bus = off.createGain();
  bus.connect(off.destination);
  // tone()/scheduleStep() draw on the shared ctx and music bus: point them at the offline graph while we schedule.
  const [liveCtx, liveBus] = [ctx, musicBus];
  ctx = off as unknown as AudioContext;
  musicBus = bus;
  try {
    for (let s = 0; s < SONG_STEPS; s++) scheduleStep(s, s * STEP);
  } catch (e) {
    console.warn('[mizu] could not render the song', e);
    return Promise.resolve(null);
  } finally {
    ctx = liveCtx;
    musicBus = liveBus;
  }
  songRender = off
    .startRendering()
    .then((full) => {
      const loop = off.createBuffer(2, loopFrames, rate);
      for (let ch = 0; ch < 2; ch++) {
        const src = full.getChannelData(ch);
        const out = loop.getChannelData(ch);
        out.set(src.subarray(0, loopFrames));
        for (let i = loopFrames; i < src.length; i++) out[i - loopFrames] += src[i];
      }
      return loop;
    })
    .catch(() => null);
  return songRender;
}

/** Render the song before it is needed, so the first touch plays it at once instead of a second later. */
function prepareMusic() {
  try {
    if (!musicOn || songRender) return;
    const c = getCtx();
    if (c) void renderSong(c.sampleRate);
  } catch {
    /* ignore */
  }
}

/**
 * Play without waiting for a touch, where the browser lets us (an installed app on a computer, say). iPhones never do on
 * a fresh launch: the context stays suspended, and the first touch swaps in a new one, as after a trip to the background.
 */
function tryAutoStart() {
  try {
    const c = getCtx();
    if (!c || unlocked) return;
    const check = () => {
      if (c !== ctx || c.state !== 'running' || unlocked) return;
      unlocked = true;
      syncMusic();
    };
    c.addEventListener('statechange', check);
    stale = true;
    void c.resume().then(check, () => {});
  } catch {
    /* ignore */
  }
}

function fadeMusic(to: number, secs: number) {
  if (!ctx || !musicBus) return;
  const g = musicBus.gain;
  const t = ctx.currentTime;
  g.cancelScheduledValues(t);
  g.setValueAtTime(g.value, t);
  g.linearRampToValueAtTime(to, t + secs);
}

function beginMusic() {
  const c = getCtx();
  if (!c || musicRunning) return;
  if (c.state !== 'running') void c.resume().catch(() => {});
  musicRunning = true;
  fadeMusic(MUSIC_LEVEL, 0.6);
  void renderSong(c.sampleRate).then((buf) => {
    if (!buf || !musicRunning || ctx !== c || musicSrc) return;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(musicBus!);
    const offset = songPos % buf.duration;
    src.start(0, offset);
    songStartedAt = c.currentTime - offset;
    musicSrc = src;
  });
}

function endMusic(fade = 0.5) {
  if (!musicRunning) return;
  musicRunning = false;
  fadeMusic(0, fade);
  const src = musicSrc;
  musicSrc = null;
  if (src && ctx) {
    songPos = ctx.currentTime - songStartedAt;
    try {
      src.stop(ctx.currentTime + fade + 0.05);
    } catch {
      /* already stopped */
    }
  }
}

/** Should music be playing right now? */
function syncMusic() {
  try {
    const want = musicOn && unlocked && document.visibilityState !== 'hidden';
    if (want) beginMusic();
    else endMusic(document.visibilityState === 'hidden' ? 0.15 : 0.5);
  } catch {
    /* ignore */
  }
}

export function startMusic() {
  musicOn = true;
  syncMusic();
}

export function stopMusic() {
  musicOn = false;
  syncMusic();
}

export function setMusicEnabled(on: boolean) {
  if (on === musicOn) return;
  on ? startMusic() : stopMusic();
}

export function setSfxEnabled(on: boolean) {
  sfxOn = on;
}

// ---------------------------------------------------------------- app wiring

let inited = false;

/** Install the gesture unlock, visibility handling and the generic tap sound. Called once, for both homes, from main.tsx. */
export function initSound(settings?: { sfxEnabled: boolean; musicEnabled: boolean }) {
  if (inited || typeof window === 'undefined') return;
  inited = true;
  if (settings) {
    sfxOn = settings.sfxEnabled;
    musicOn = settings.musicEnabled;
  }
  if (musicOn) tryAutoStart();
  setTimeout(prepareMusic, 600); // once the first screen has settled

  // Kept for the app's lifetime: iOS only accepts resume() from touchend/click (not pointerdown),
  // and re-suspends the context ('interrupted') after the app was backgrounded or a call came in.
  // unlockAudio() is a no-op while the context is already running, so this stays cheap.
  const onGesture = () => {
    if (!unlocked || !ctx || ctx.state !== 'running') unlockAudio();
  };
  for (const ev of ['pointerdown', 'touchend', 'click', 'keydown'] as const) window.addEventListener(ev, onGesture, { capture: true, passive: true });

  document.addEventListener('visibilitychange', () => {
    try {
      if (document.visibilityState === 'hidden') {
        endMusic(0.1);
      } else {
        if (ctx && ctx.state !== 'running' && unlocked) {
          void ctx.resume().catch(() => {});
          stale = true; // if that resume doesn't take, the next tap anywhere rebuilds the context
          // iOS can refuse for a moment while it hands the sound back: ask again before leaving it to a tap.
          for (const ms of [300, 1200]) {
            setTimeout(() => {
              if (ctx && ctx.state !== 'running' && document.visibilityState !== 'hidden') void ctx.resume().catch(() => {});
            }, ms);
          }
        }
        syncMusic();
      }
    } catch {
      /* ignore */
    }
  });

  // One delegated listener for every button. A button can opt out with data-sfx="none".
  // It waits a beat so a specific sound (sip, open, buy…) fired by the same press wins over the generic tap.
  document.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest?.('button');
    if (!btn || btn.dataset.sfx === 'none' || (btn as HTMLButtonElement).disabled) return;
    const at = performance.now();
    const isSwitch = btn.classList.contains('switch');
    setTimeout(() => {
      if (lastSpecific >= at - 30) return;
      playSfx(isSwitch ? 'toggle' : 'tap');
    }, 0);
  });
}
