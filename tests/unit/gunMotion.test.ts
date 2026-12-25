import { afterEach, describe, expect, it, vi } from 'vitest';
import { GUNS, gun as gunById } from '../../src/game/guns.ts';
import { BOB, FEEL, MAX_CASINGS, REST, SWAY, forget, poseAt, restsAt, type GunEvent, type Pose } from '../../src/ui/viewmodel/pose.ts';
import { askForMotion, motionAnswered, turnRate, watchTurns } from '../../src/ui/viewmodel/motion.ts';

const NOW = 20_000;
/** Raised a while ago. */
const UP: GunEvent = { kind: 'hold', at: 0, on: true };
const shot = (at: number, last = false): GunEvent => ({ kind: 'shot', at, last });
const turn = (at: number, left: number, up = 0): GunEvent => ({ kind: 'turn', at, left, up });
const NUMBERS = ['right', 'lift', 'back', 'climb', 'swing', 'tip', 'action'] as const;
/** The breathing is this much at the most. */
const BREATH = 2 * BOB.lift;

describe.each(GUNS.map((g) => [g.id] as const))('how the %s moves', (id) => {
  const g = gunById(id);
  const at = (t: number, ...events: GunEvent[]) => poseAt(g, NOW + t, events);
  /** Every millisecond of it. */
  const film = (ms: number, ...events: GunEvent[]) => Array.from({ length: ms }, (_, t) => at(t, ...events));
  const most = (frames: Pose[], k: (typeof NUMBERS)[number]) => Math.max(...frames.map((p) => p[k]));

  it('is out of view until it is brought up, then comes up from below', () => {
    expect(at(0).hidden).toBe(true);
    const up: GunEvent = { kind: 'hold', at: NOW, on: true };
    const frames = film(700, up);
    expect(frames[0].hidden).toBe(true);
    expect(frames[60].hidden).toBe(false);
    expect(frames[60].lift).toBeLessThan(-0.5);
    // Up in under half a second, and not far past where it rests.
    expect(frames[450].lift).toBeGreaterThan(-0.05);
    expect(most(frames, 'lift')).toBeLessThan(0.05);
  });

  it('only breathes once everything has played out', () => {
    for (const e of [{ ...UP, at: NOW }, shot(NOW), { kind: 'reload', at: NOW } as GunEvent, turn(NOW, 0.5, 0.5)]) {
      const events = e.kind === 'hold' ? [e] : [UP, e];
      const rest = e.kind === 'turn' ? NOW + 800 : restsAt(g, events);
      const p = poseAt(g, rest, events);
      for (const k of NUMBERS) expect(Math.abs(p[k]), `${e.kind}: ${k}`).toBeLessThan(k === 'lift' || k === 'right' ? BREATH + 0.003 : 0.003);
      expect(p).toMatchObject({ flash: null, casings: [], hidden: false });
    }
  });

  it('kicks back and climbs on a shot, with a flash and its action working', () => {
    const frames = film(1200, UP, shot(NOW));
    expect(most(frames, 'back')).toBeCloseTo(FEEL[id].back, 2);
    expect(most(frames, 'climb')).toBeCloseTo((FEEL[id].climb * Math.PI) / 180, 2);
    expect(most(frames, 'action')).toBeCloseTo(1, 2);
    // It kicks first, and the muzzle follows.
    const when = (k: 'back' | 'climb') => frames.findIndex((p) => p[k] === most(frames, k));
    expect(when('back')).toBeLessThan(when('climb'));
    expect(when('climb')).toBeLessThan(110);
    expect(frames[0].flash).not.toBeNull();
    expect(frames.filter((p) => p.flash !== null).length).toBeLessThan(80);
    expect(frames.some((p) => p.casings.length)).toBe(g.sound.casing);
  });

  it('never jumps, whatever happens to it and in whatever order', () => {
    const events = [
      { kind: 'hold', at: NOW, on: true },
      shot(NOW + 90),
      shot(NOW + 180),
      { kind: 'scope', at: NOW + 240, on: true },
      { kind: 'scope', at: NOW + 300, on: false }, // let go before it was down
      ...Array.from({ length: 20 }, (_, i) => turn(NOW + 320 + i * 16, 0.05, -0.03)),
      { kind: 'reload', at: NOW + 500 },
      { kind: 'hold', at: NOW + 900, on: false },
      { kind: 'hold', at: NOW + 960, on: true },
    ] as GunEvent[];
    events.sort((a, b) => a.at - b.at);
    const frames = film(1200 + g.reloadMs, ...events);
    // The most each may move in a millisecond: the slide is quick, and a round slams the gun back.
    const step = { right: 0.02, lift: 0.03, back: FEEL[id].back * 0.2, climb: 0.03, swing: 0.02, tip: 0.02, action: 0.09 };
    for (let i = 1; i < frames.length; i++) for (const k of NUMBERS) expect(Math.abs(frames[i][k] - frames[i - 1][k]), `${k} at ${i} ms`).toBeLessThan(step[k]);
  });

  it('dips for a reload and works the action before coming back', () => {
    const during = (t: number) => at(t * g.reloadMs, UP, { kind: 'reload', at: NOW });
    expect(during(0.4).lift).toBeLessThan(-0.5);
    expect(during(0.74).action).toBe(1);
    expect(during(0.9).action).toBe(0);
    expect(during(0.9).lift).toBeGreaterThan(-0.25);
  });

  it('locks a slide back when it is empty, every time, until a reload or a respawn', () => {
    const locked = g.sound.action === 'slide' ? 1 : 0;
    const empty = [UP, shot(NOW - 9000, true)];
    expect(at(0, ...empty).action).toBe(locked);
    const reloaded: GunEvent[] = [...empty, { kind: 'reload', at: NOW - 8000 }];
    expect(at(0, ...reloaded).action).toBe(0);
    expect(at(0, ...reloaded, shot(NOW - 3000, true)).action).toBe(locked);
    expect(at(0, ...empty, { kind: 'hold', at: NOW - 5000, on: false }, { kind: 'hold', at: NOW - 2000, on: true }).action).toBe(0);
  });

  it('drops out of view for the scope and comes straight back', () => {
    const on: GunEvent = { kind: 'scope', at: NOW, on: true };
    expect(at(200, UP, on).hidden).toBe(true);
    const off: GunEvent = { kind: 'scope', at: NOW + 400, on: false };
    expect(at(700, UP, on, off).hidden).toBe(false);
    expect(at(700, UP, on, off).lift).toBeGreaterThan(-0.05);
  });

  it('is left behind by a turn, but only so far', () => {
    const spin = (left: number, up: number) => film(500, UP, ...Array.from({ length: 30 }, (_, i) => turn(NOW + i * 16, left, up)));
    const span = (frames: Pose[], k: 'right' | 'lift' | 'swing' | 'climb') => frames.map((p) => p[k]);
    // Turning left leaves it to the right with the muzzle trailing; looking up leaves it low.
    expect(Math.max(...span(spin(0.03, 0), 'right'))).toBeGreaterThan(0.02);
    expect(Math.min(...span(spin(0.03, 0), 'swing'))).toBeLessThan(-0.02);
    expect(Math.min(...span(spin(0, 0.03), 'lift'))).toBeLessThan(-0.02);
    expect(Math.min(...span(spin(0, 0.03), 'climb'))).toBeLessThan(-0.02);
    for (const [left, up] of [[5, 5], [-5, -5]]) {
      const frames = spin(left, up);
      expect(Math.max(...span(frames, 'right').map(Math.abs))).toBeLessThanOrEqual(SWAY.shift + BREATH);
      expect(Math.max(...span(frames, 'lift').map(Math.abs))).toBeLessThanOrEqual(SWAY.shift + BREATH);
      expect(Math.max(...span(frames, 'swing').map(Math.abs))).toBeLessThanOrEqual(SWAY.turn);
      expect(Math.max(...span(frames, 'climb').map(Math.abs))).toBeLessThanOrEqual(SWAY.turn);
    }
  });

  it('can be played again: the same at any moment, however often and in any order', () => {
    const events = [UP, shot(NOW), turn(NOW + 20, 0.1), shot(NOW + 120), { kind: 'scope', at: NOW + 300, on: true }, { kind: 'scope', at: NOW + 700, on: false }, shot(NOW + 1500, true), { kind: 'reload', at: NOW + 1800 }] as GunEvent[];
    const times = Array.from({ length: 300 }, (_, i) => NOW + i * 13);
    const forwards = times.map((t) => poseAt(g, t, events));
    expect(times.toReversed().map((t) => poseAt(g, t, events)).toReversed()).toEqual(forwards);
    // What happens later doesn't change it.
    expect(times.map((t) => poseAt(g, t, events.filter((e) => e.at <= t)))).toEqual(forwards);
  });

  it('looks the same after the old events are forgotten', () => {
    const old = [UP, ...Array.from({ length: 200 }, (_, i) => turn(100 + i * 16, 0.02)), shot(4000), { kind: 'scope', at: 4100, on: true }, { kind: 'scope', at: 4500, on: false }, shot(5000, true)] as GunEvent[];
    const events = [...old, turn(NOW, 0.1), { kind: 'scope', at: NOW + 50, on: true }] as GunEvent[];
    const kept = forget(events, NOW);
    expect(kept.length).toBeLessThan(6);
    for (let t = 0; t < 600; t += 10) expect(at(t, ...kept)).toEqual(at(t, ...events));
  });

  it('is there or not, and never moves, with reduced motion', () => {
    for (const e of [shot(NOW), { kind: 'reload', at: NOW }, turn(NOW, 1, 1)] as GunEvent[]) expect(poseAt(g, NOW + 30, [UP, e], true)).toEqual(REST);
    expect(poseAt(g, NOW + 30, [UP, { kind: 'scope', at: NOW, on: true }], true)).toEqual({ ...REST, hidden: true });
    expect(poseAt(g, NOW, [], true).hidden).toBe(true);
  });
});

describe('a gun that keeps firing', () => {
  it.each(['stinger', 'triplet'] as const)('builds up its kick and fills the air with casings: %s', (id) => {
    const g = gunById(id), gap = g.burst?.gapMs ?? g.fireMs;
    const peak = (n: number) => {
      const events = [UP, ...Array.from({ length: n }, (_, i) => shot(NOW + i * gap))];
      const frames = Array.from({ length: n * gap + 300 }, (_, t) => poseAt(g, NOW + t, events));
      return { climb: Math.max(...frames.map((p) => p.climb)), casings: Math.max(...frames.map((p) => p.casings.length)) };
    };
    const one = peak(1), many = peak(12);
    expect(many.climb).toBeGreaterThan(one.climb * 1.1);
    expect(many.climb).toBeLessThan(one.climb * 2);
    expect(many.casings).toBeGreaterThan(3);
    expect(many.casings).toBeLessThanOrEqual(MAX_CASINGS);
  });
});

describe('the motion sensors', () => {
  // The phone's own axes: x to the right of the upright phone, y to its top.
  it.each([
    ['upright', 0, { beta: 90 }, { alpha: 90 }],
    ['on its left side', 90, { alpha: 90 }, { beta: -90 }],
    ['on its right side', 270, { alpha: -90 }, { beta: 90 }],
    ['upside down', 180, { beta: -90 }, { alpha: -90 }],
  ])('know left from up with the phone %s', (_name, angle, turningLeft, lookingUp) => {
    const none = { alpha: 0, beta: 0, gamma: 0 };
    const a = turnRate({ ...none, ...turningLeft }, angle);
    expect(a.left).toBeCloseTo(Math.PI / 2, 6);
    expect(a.up).toBeCloseTo(0, 6);
    const b = turnRate({ ...none, ...lookingUp }, angle);
    expect(b.left).toBeCloseTo(0, 6);
    expect(b.up).toBeCloseTo(Math.PI / 2, 6);
  });

  it('count as still when a phone has none', () => {
    const { left, up } = turnRate({ alpha: null, beta: null, gamma: null }, 90);
    expect(left).toBeCloseTo(0);
    expect(up).toBeCloseTo(0);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  /** A phone whose player answers `says`, or takes their time. */
  function phone(says: string | null, { reduced = false } = {}) {
    const store = new Map<string, string>();
    let give = (_: string) => {};
    const requestPermission = vi.fn(() => (says ? Promise.resolve(says) : new Promise<string>((r) => (give = r))));
    const DeviceMotionEvent = Object.assign(function () {}, { requestPermission });
    const heard = new Map<string, (e: unknown) => void>();
    vi.stubGlobal('DeviceMotionEvent', DeviceMotionEvent);
    vi.stubGlobal('window', { DeviceMotionEvent, addEventListener: (k: string, f: (e: unknown) => void) => heard.set(k, f), removeEventListener: (k: string) => heard.delete(k) });
    vi.stubGlobal('screen', { orientation: { angle: 0 } });
    vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    return { requestPermission, heard, answer: (said: string) => give(said) };
  }

  it('are asked for again next time after a yes, but never after a no', async () => {
    const yes = phone('granted');
    askForMotion();
    await motionAnswered();
    askForMotion();
    expect(yes.requestPermission).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();

    const no = phone('denied');
    askForMotion();
    await motionAnswered();
    askForMotion();
    expect(no.requestPermission).toHaveBeenCalledTimes(1);
  });

  it('are not asked for with reduced motion, or where there is nothing to ask', async () => {
    const p = phone('granted', { reduced: true });
    askForMotion();
    expect(p.requestPermission).not.toHaveBeenCalled();
    vi.stubGlobal('window', {});
    expect(askForMotion).not.toThrow();
  });

  it('hold the camera back until the player answers, but not for ever', async () => {
    vi.useFakeTimers();
    const p = phone(null);
    askForMotion();
    let opened = 0;
    motionAnswered().then(() => opened++);
    await vi.advanceTimersByTimeAsync(5000);
    expect(opened).toBe(0);
    p.answer('granted');
    await vi.advanceTimersByTimeAsync(0);
    expect(opened).toBe(1);

    askForMotion();
    motionAnswered().then(() => opened++);
    await vi.advanceTimersByTimeAsync(16_000);
    expect(opened).toBe(2);
  });

  it('report how far the phone turned, and nothing for the time they were off', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const p = phone('granted');
    const turns: number[] = [];
    const stop = watchTurns((left) => turns.push(left));
    const sense = () => p.heard.get('devicemotion')!({ rotationRate: { alpha: 0, beta: 90, gamma: 0 } });
    sense();
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(20);
      sense();
    }
    expect(turns.length).toBe(10);
    expect(turns.reduce((a, b) => a + b)).toBeCloseTo((90 * 0.2 * Math.PI) / 180, 5);
    vi.advanceTimersByTime(3000);
    sense();
    expect(turns.length).toBe(10);
    stop();
    expect(p.heard.size).toBe(0);
  });
});
