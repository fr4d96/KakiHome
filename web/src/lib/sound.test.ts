import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Just enough Web Audio to follow when the song starts. `allow` = the browser lets sound run without a touch. */
let allow = false;
let contexts: FakeContext[] = [];
let renders = 0;
type Listener = (e: { target: null }) => void;
const listeners = new Map<string, Listener[]>();
const fire = (type: string) => (listeners.get(type) ?? []).forEach((l) => l({ target: null }));

const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
const node = () => ({ gain: param(), frequency: param(), Q: param(), connect() {}, start() {}, stop() {} });

class FakeContext {
  state = 'suspended';
  currentTime = 0;
  sampleRate = 100;
  destination = {};
  songs = 0;
  constructor() { contexts.push(this); }
  addEventListener() {}
  createGain = node;
  createOscillator = node;
  createBiquadFilter = node;
  createBuffer(_ch: number, frames: number) { return { duration: frames / 100, getChannelData: () => new Float32Array(frames) }; }
  createBufferSource() {
    const src = { buffer: null, loop: false, connect() {}, stop() {}, start: () => { if (src.loop) this.songs++; } };
    return src;
  }
  async resume() { if (allow) this.state = 'running'; }
  async close() { this.state = 'closed'; }
}
class FakeOffline extends FakeContext {
  constructor(_ch: number, private frames: number) { super(); contexts.pop(); }
  async startRendering() { renders++; return this.createBuffer(2, this.frames); }
}

const songs = () => contexts.reduce((n, c) => n + c.songs, 0);

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  allow = false;
  contexts = [];
  renders = 0;
  listeners.clear();
  const addEventListener = (t: string, l: Listener) => void listeners.set(t, [...(listeners.get(t) ?? []), l]);
  vi.stubGlobal('window', { AudioContext: FakeContext, OfflineAudioContext: FakeOffline, addEventListener });
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const start = async (musicEnabled = true) => {
  const { initSound } = await import('./sound');
  initSound({ sfxEnabled: true, musicEnabled });
  await vi.advanceTimersByTimeAsync(1000);
};

describe('music at launch', () => {
  it('plays with no touch when the browser allows it', async () => {
    allow = true;
    await start();
    expect(songs()).toBe(1);
  });
  it('is ready before the first touch, then plays on it (iPhone)', async () => {
    await start();
    expect(songs()).toBe(0);
    expect(renders).toBe(1);
    allow = true;
    fire('touchend');
    await vi.advanceTimersByTimeAsync(0);
    expect(songs()).toBe(1);
    expect(renders).toBe(1);
    fire('click');
    await vi.advanceTimersByTimeAsync(0);
    expect(songs()).toBe(1);
  });
  it('stays silent, and renders nothing, when music is off', async () => {
    allow = true;
    await start(false);
    fire('touchend');
    await vi.advanceTimersByTimeAsync(1000);
    expect(songs()).toBe(0);
    expect(renders).toBe(0);
  });
});
