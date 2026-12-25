// The kill replay's timing, its few seconds of video, and what the recorder does when the phone
// can't keep up. The finished video is checked in the browser (tests/e2e/clips.mjs).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PeoplePipeline } from '../../src/detect/peoplePipeline.ts';
import { finalKill, scoreboard, type ShotRecord } from '../../src/game/score.ts';
import { killLine, soundsFor, type Kill } from '../../src/replay/kill.ts';
import { Recorder, slowsTheAI } from '../../src/replay/recorder.ts';
import { Ring } from '../../src/replay/ring.ts';
import { CLIP, clipTimeOf, cropOf, inCrop, matchTimeAt, speedAt, timelineFor, zoomAt, type Timeline } from '../../src/replay/timeline.ts';

const SHOT = 100_000;
const full = timelineFor(SHOT, SHOT - 4000, SHOT + 2000)!;
/** Every frame of the clip until it freezes. */
const frames = (tl: Timeline) => Array.from({ length: Math.ceil(tl.freezeAt * CLIP.fps) }, (_, i) => i / CLIP.fps);

describe('the clip timeline', () => {
  it('is 7 to 9 seconds: a run-up, slow motion, a freeze frame and the end card', () => {
    expect(full.duration).toBeGreaterThan(7);
    expect(full.duration).toBeLessThan(9);
    expect(full.slowAt).toBeGreaterThan(1.5);
    expect(full.shotAt).toBeGreaterThan(full.slowAt);
    expect(full.freezeAt).toBeGreaterThan(full.shotAt + 1);
    expect(full.cardAt - full.freezeAt).toBeCloseTo(CLIP.freeze);
    expect(full.duration - full.cardAt).toBeCloseTo(CLIP.card);
  });

  it('runs at full speed, then at 0.3x through the shot, then stands still', () => {
    expect(speedAt(full, 0.5)).toBe(1);
    expect(speedAt(full, full.shotAt)).toBeCloseTo(CLIP.slow);
    expect(speedAt(full, full.freezeAt + 0.5)).toBe(0);
    expect(matchTimeAt(full, 1) - matchTimeAt(full, 0)).toBeCloseTo(1000);
    expect(matchTimeAt(full, full.duration)).toBe(matchTimeAt(full, full.freezeAt));
  });

  it('shows exactly the recorded time around the shot, and never goes back', () => {
    expect(matchTimeAt(full, 0)).toBe(SHOT - CLIP.before);
    expect(matchTimeAt(full, full.freezeAt)).toBeCloseTo(SHOT + CLIP.after);
    expect(matchTimeAt(full, full.shotAt)).toBeCloseTo(SHOT);
    const times = frames(full).map((t) => matchTimeAt(full, t));
    for (let i = 1; i < times.length; i++) expect(times[i]).toBeGreaterThan(times[i - 1]);
  });

  it('finds any moment of the match in the clip', () => {
    for (const at of [SHOT - 2000, SHOT - 350, SHOT - 50, SHOT, SHOT + 200]) expect(matchTimeAt(full, clipTimeOf(full, at))).toBeCloseTo(at, 1);
  });

  it('makes do with less: a shot just after the start, or a match that ended on it', () => {
    for (const [first, last] of [[SHOT - 450, SHOT + 2000], [SHOT - 4000, SHOT + 5], [SHOT - 900, SHOT + 60]]) {
      const tl = timelineFor(SHOT, first, last)!;
      expect(matchTimeAt(tl, 0)).toBeGreaterThanOrEqual(first);
      expect(matchTimeAt(tl, tl.freezeAt)).toBeLessThanOrEqual(Math.max(last, SHOT + 80));
      for (let i = 1; i < tl.speeds.length; i++) expect(tl.speeds[i][0]).toBeGreaterThanOrEqual(tl.speeds[i - 1][0]);
      expect(tl.duration).toBeGreaterThan(3);
    }
  });

  it('gives up when nothing useful was recorded', () => {
    expect(timelineFor(SHOT, SHOT - 100, SHOT + 2000)).toBeNull();
    expect(timelineFor(SHOT, SHOT - 4000, SHOT - 300)).toBeNull();
  });
});

describe('the clip picture', () => {
  it('is the upright 9:16 middle of the camera, whichever way the phone is held', () => {
    expect(cropOf(1920, 1080, 1)).toEqual({ x: 656.25, y: 0, w: 607.5, h: 1080 });
    expect(cropOf(1080, 1920, 1)).toEqual({ x: 0, y: 0, w: 1080, h: 1920 });
    const tall = cropOf(1080, 2400, 1);
    expect([tall.w, tall.h, tall.y]).toEqual([1080, 1920, 240]);
  });

  it('is as close as the scope was', () => {
    const c = cropOf(1920, 1080, 4);
    expect(c.w).toBeCloseTo(607.5 / 4);
    expect(c.x + c.w / 2).toBeCloseTo(960);
    expect(c.y + c.h / 2).toBeCloseTo(540);
  });

  it('knows where the target is in it', () => {
    const a = inCrop({ x: 960 - 50, y: 340, w: 100, h: 400 }, cropOf(1920, 1080, 1));
    expect(a.x + a.w / 2).toBeCloseTo(0.5);
    expect(a.h).toBeCloseTo(400 / 1080);
  });

  it('pushes in on the target, further when they are far away, and never past the edge', () => {
    const near = { x: 0.3, y: 0.1, w: 0.4, h: 0.8 }, far = { x: 0.8, y: 0.4, w: 0.1, h: 0.2 };
    expect(zoomAt(full, 0, near)).toEqual({ scale: 1, x: 0.5, y: 0.5 });
    expect(zoomAt(full, full.shotAt, far).scale).toBeGreaterThan(zoomAt(full, full.shotAt, near).scale);
    for (const target of [near, far, { x: -0.4, y: 0.9, w: 0.3, h: 0.5 }]) {
      for (const t of frames(full)) {
        const z = zoomAt(full, t, target), half = 0.5 / z.scale;
        for (const v of [z.x, z.y]) {
          expect(v - half).toBeGreaterThanOrEqual(-1e-9);
          expect(v + half).toBeLessThanOrEqual(1 + 1e-9);
        }
      }
    }
  });
});

describe('the last few seconds of video', () => {
  /** 30 pictures a second with a key frame every second, up to `ms`. */
  const film = (ms: number, keep = 4000) => {
    const ring = new Ring<number>(keep);
    for (let i = 0; i * 33 <= ms; i++) ring.push({ at: i * 33, key: i % 30 === 0, data: i });
    return ring;
  };

  it('keeps about four seconds, however long the match is', () => {
    const ring = film(600_000);
    expect(ring.length).toBeGreaterThanOrEqual(4000 / 33);
    expect(ring.length).toBeLessThanOrEqual(5100 / 33);
  });

  it('always hands out video that starts with a key frame, from before the time asked for', () => {
    const ring = film(20_000);
    for (let from = 16_100; from < 19_000; from += 170) {
      const got = ring.between(from, from + 900);
      expect(got[0].key).toBe(true);
      expect(got[0].at).toBeLessThanOrEqual(from);
      expect(got.at(-1)!.at).toBeLessThanOrEqual(from + 900);
      expect(got.at(-1)!.at).toBeGreaterThan(from + 900 - 34);
    }
  });

  it('ignores pictures from before the first key frame, which nothing can open', () => {
    const ring = new Ring<number>(4000);
    ring.push({ at: 0, key: false, data: 0 });
    expect(ring.length).toBe(0);
    ring.push({ at: 33, key: true, data: 1 });
    expect(ring.between(0, 100).map((x) => x.data)).toEqual([1]);
  });

  it('gives what it has when asked for more than that', () => {
    const got = film(1000).between(-5000, 5000);
    expect(got[0].at).toBe(0);
    expect(got.at(-1)!.at).toBe(990);
  });
});

describe('the clip sound and words', () => {
  const kill: Pick<Kill, 'hits' | 'sounds'> = {
    hits: [{ at: SHOT - 700, head: false }, { at: SHOT, head: true }],
    sounds: [
      { at: SHOT - 700, name: 'gunshot:blip' },
      { at: SHOT - 480, name: 'impact' },
      { at: SHOT, name: 'gunshot:blip' },
      { at: SHOT + 250, name: 'impact' },
      { at: SHOT + 250, name: 'headshot' },
      { at: SHOT + 260, name: 'kill' },
      { at: SHOT - 3000, name: 'reload:blip' },
      { at: SHOT + 5000, name: 'gunshot:blip' },
    ],
  };
  const list = soundsFor(kill, full).map(([name, ms]) => [name, Math.round(ms + full.from - SHOT)]);

  it('plays each hit with its hit marker, not when the news of it came', () => {
    expect(list).toEqual([['gunshot:blip', -700], ['impact', -670], ['gunshot:blip', 0], ['impact', 30], ['headshot', 30]]);
  });

  it('asks for nothing before the clip or after the picture stops', () => {
    const end = matchTimeAt(full, full.freezeAt) - full.from;
    for (const [, ms] of soundsFor(kill, full)) {
      expect(ms).toBeGreaterThanOrEqual(0);
      expect(ms).toBeLessThan(end);
    }
  });

  it('says what it was done with and from how far', () => {
    expect(killLine({ via: 'gun', gun: 'blip', head: true, distanceM: 13.6 })).toBe('Blip headshot, 14 m');
    expect(killLine({ via: 'gun', gun: 'longshot', head: false, distanceM: null })).toBe('Longshot');
    expect(killLine({ via: 'grenade', gun: 'blip', head: false, distanceM: 0.3 })).toBe('Grenade, 1 m');
  });
});

describe('the final kill', () => {
  const players = { a: { name: 'Ann', slot: 0 }, b: { name: 'Bob', slot: 1 } };
  const shot = (id: string, by: string, at: number, kill = true): ShotRecord => ({ id, by, target: by === 'a' ? 'b' : 'a', via: 'ai', dist: 5, at, kill });
  const final = (shots: ShotRecord[]) => finalKill(scoreboard(players, shots), shots)?.id ?? null;

  it("is the winner's last kill", () => {
    expect(final([shot('1', 'a', 1), shot('2', 'b', 2), shot('3', 'a', 3), shot('4', 'a', 4, false)])).toBe('3');
  });

  it('is nobody\'s in a tie or without a kill', () => {
    expect(final([shot('1', 'a', 1), shot('2', 'b', 2)])).toBeNull();
    expect(final([shot('1', 'a', 1, false)])).toBeNull();
  });
});

describe('the recorder', () => {
  /** What the fake encoder does with each picture. */
  let mode: 'works' | 'silent' | 'breaks';
  let supported: boolean;
  let configs: { width: number; codec: string }[];
  let fps: number;
  let frame: (() => void) | null;
  let stored: Map<string, string>;
  let page: { visibilityState: string; createElement: () => unknown };

  class FakeEncoder {
    static isConfigSupported = async () => ({ supported });
    state = 'unconfigured';
    encodeQueueSize = 0;
    private on: { output: (chunk: unknown, meta: unknown) => void; error: (e: Error) => void };
    constructor(on: FakeEncoder['on']) {
      this.on = on;
    }
    configure(c: { width: number; codec: string }) {
      this.state = 'configured';
      configs.push(c);
    }
    encode(f: { timestamp: number }, o: { keyFrame: boolean }) {
      if (mode === 'breaks') this.on.error(new Error('broken'));
      if (mode === 'works') this.on.output({ timestamp: f.timestamp, type: o.keyFrame ? 'key' : 'delta' }, { decoderConfig: { codec: 'avc1' } });
    }
    async flush() {}
    close() {
      this.state = 'closed';
    }
  }
  const video = { videoWidth: 1920, videoHeight: 1080, readyState: 4, paused: false, srcObject: null, requestVideoFrameCallback: (cb: () => void) => (frame = cb) };
  const make = () => new Recorder(video as unknown as HTMLVideoElement, { stats: { get fps() { return fps; } } } as unknown as PeoplePipeline, () => 1);
  /** Lets `ms` go by with the camera running at 30 pictures a second. */
  const film = async (ms: number) => {
    for (let t = 0; t < ms; t += 33) {
      await vi.advanceTimersByTimeAsync(33);
      const show = frame;
      frame = null;
      show?.();
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
    [mode, supported, configs, fps, frame] = ['works', true, [], 20, null];
    vi.stubGlobal('window', { VideoEncoder: FakeEncoder, VideoDecoder: class {}, setInterval: (f: () => void, ms: number) => setInterval(f, ms) });
    vi.stubGlobal('VideoEncoder', FakeEncoder);
    vi.stubGlobal('VideoFrame', class { timestamp: number; constructor(_: unknown, o: { timestamp: number }) { this.timestamp = o.timestamp; } close() {} });
    page = { visibilityState: 'visible', createElement: () => ({ getContext: () => ({ drawImage() {} }) }) };
    vi.stubGlobal('document', page);
    stored = new Map();
    vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts once the AI is up to speed, in H.264 Baseline at 720 wide', async () => {
    fps = 0;
    const r = make();
    await film(3000);
    expect(r.state).toBe('waiting');
    fps = 20;
    await film(2500);
    expect([r.state, configs.length, configs[0].width]).toEqual(['recording', 1, 720]);
    expect(configs[0].codec).toMatch(/^avc1\.42/);
  });

  it('hands over the video of a kill once the moments after it are filmed', async () => {
    const r = make();
    await film(8000);
    const shot = performance.now();
    let got: Awaited<ReturnType<Recorder['footage']>> = null;
    r.footage(shot - 2300, shot + 600).then((f) => (got = f));
    await film(300);
    expect(got).toBeNull();
    await film(500);
    const { chunks } = got!;
    expect(chunks[0].key).toBe(true);
    expect(chunks[0].at).toBeLessThanOrEqual(shot - 2300);
    expect(chunks.at(-1)!.at).toBeGreaterThan(shot + 550);
    expect(chunks.length).toBeLessThan(4 * 31);
  });

  it('does not wait for a camera that has stopped, or a match that is over', async () => {
    const r = make();
    await film(6000);
    const shot = performance.now();
    const one = r.footage(shot - 2300, shot + 600);
    await vi.advanceTimersByTimeAsync(2000);
    expect((await one)!.chunks.length).toBeGreaterThan(60);
    const two = r.footage(shot - 2300, performance.now() + 600);
    await r.stop();
    expect((await two)!.chunks.length).toBeGreaterThan(60);
  });

  it('tries a smaller picture, then gives up, when no video comes out or the encoder breaks', async () => {
    for (const bad of ['silent', 'breaks'] as const) {
      [mode, configs] = [bad, []];
      const r = make();
      await film(16_000);
      expect([bad, r.state, configs.map((c) => c.width)]).toEqual([bad, 'off', [720, 540]]);
      expect(await r.footage(0, performance.now() + 600)).toBeNull();
    }
  });

  it('waits for an encoder that takes a few seconds to start', async () => {
    mode = 'silent';
    const r = make();
    await film(6500);
    mode = 'works';
    await film(3000);
    expect([r.state, r.size, configs.length]).toEqual(['recording', 0, 1]);
  });

  it('steps down when it slows the AI, and carries on when that helps', async () => {
    const r = make();
    await film(4000);
    fps = 13;
    await film(4000);
    expect(configs.map((c) => c.width)).toEqual([720, 540]);
    fps = 19;
    await film(10_000);
    expect([r.state, r.size]).toEqual(['recording', 1]);
  });

  it('forgives a short dip', async () => {
    const r = make();
    await film(4000);
    fps = 12;
    await film(1500);
    fps = 20;
    await film(4000);
    expect([r.state, r.size]).toEqual(['recording', 0]);
    expect(slowsTheAI(20, 17)).toBe(false);
    expect(slowsTheAI(20, 15)).toBe(true);
  });

  it('lets go of the camera if it jams, and leaves that phone alone for a week', async () => {
    const r = make();
    await film(4000);
    expect(r.state).toBe('recording');
    await vi.advanceTimersByTimeAsync(5000);
    expect(r.state).toBe('recording');
    await vi.advanceTimersByTimeAsync(5000);
    expect([r.state, stored.size]).toEqual(['off', 1]);
    expect(make().state).toBe('off');
    vi.setSystemTime(Date.now() + 8 * 24 * 3600 * 1000);
    expect(make().state).toBe('waiting');
  });

  it('does not mistake a phone call or another app for a jam', async () => {
    const r = make();
    await film(4000);
    page.visibilityState = 'hidden';
    await vi.advanceTimersByTimeAsync(60_000);
    page.visibilityState = 'visible';
    await film(4000);
    expect([r.state, r.size, stored.size]).toEqual(['recording', 0, 0]);
  });

  it('stays off on a phone that cannot do it', async () => {
    supported = false;
    const r = make();
    await film(4000);
    expect([r.state, configs.length]).toEqual(['off', 0]);
    vi.stubGlobal('window', {});
    expect(make().state).toBe('off');
  });
});
