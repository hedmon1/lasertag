import { describe, expect, it } from 'vitest';
import { ROUNDS } from '../../src/game/rounds.ts';
import { pack, unpack } from '../../src/replay/saved.ts';
import { closeUpAt, matchTimeAt, speedAt, takeAt, takesLength, takesOf, timelineFor } from '../../src/replay/timeline.ts';

const SHOT = 50_000, tl = timelineFor(SHOT, SHOT - 4000, SHOT + 1000)!, takes = takesOf(tl), long = takesLength(takes);

describe('the killcam after a kill', () => {
  it('fits in the shortest break, and before the scoreboard', () => {
    // From the kill: the second it lands, a moment to start, both takes, and a look at the end of it.
    expect(ROUNDS.landMs + 500 + long * 1000 + 800).toBeLessThan(ROUNDS.rules.respawnMs);
    expect(500 + long * 1000 + 800).toBeLessThan(ROUNDS.finalMs);
  });

  it('shows the shot twice: once from the gun, then close and slower', () => {
    const [first, second] = takes;
    expect(takes.map((t) => t.close)).toEqual([false, true]);
    for (const t of takes) expect(t.from < tl.shotAt && t.to > tl.shotAt).toBe(true);
    expect(speedAt(tl, first.from) * first.speed).toBe(1);
    expect(speedAt(tl, tl.shotAt) * second.speed).toBeLessThan(speedAt(tl, tl.shotAt) * first.speed);
    expect(second.to).toBe(tl.freezeAt);
  });

  it('plays them one after the other, each forwards, and ends on the freeze frame', () => {
    let last = takeAt(takes, 0);
    expect(last).toMatchObject({ n: 0, t: takes[0].from });
    for (let s = 0.02; s < long; s += 0.02) {
      const now = takeAt(takes, s);
      expect(now.n === last.n ? now.t > last.t : now.n === last.n + 1 && now.since < 0.03).toBe(true);
      last = now;
    }
    expect(last.t).toBeCloseTo(tl.freezeAt, 1);
    expect(takeAt(takes, long + 1).t).toBeCloseTo(tl.freezeAt + 1, 5);
    expect(matchTimeAt(tl, takeAt(takes, long + 1).t)).toBeCloseTo(matchTimeAt(tl, tl.freezeAt), 5);
  });

  it('gets closer to them without leaving the picture', () => {
    for (const area of [{ x: 0.4, y: 0.3, w: 0.2, h: 0.5 }, { x: 0, y: 0, w: 0.05, h: 0.08 }, { x: 0.9, y: 0.8, w: 0.1, h: 0.2 }]) {
      let before = 0;
      for (let t = takes[1].from; t <= tl.freezeAt; t += 0.1) {
        const { scale, x, y } = closeUpAt(tl, t, area), edge = 0.5 / scale;
        expect(scale).toBeGreaterThanOrEqual(1.35);
        expect(scale).toBeGreaterThanOrEqual(before);
        for (const at of [x, y]) expect(at >= edge - 1e-9 && at <= 1 - edge + 1e-9).toBe(true);
        before = scale;
      }
    }
  });

  it('keeps their head in the picture', () => {
    for (const h of [0.25, 0.4, 0.55, 0.7]) {
      const area = { x: 0.35, y: 0.25, w: 0.3, h }, { scale, y } = closeUpAt(tl, tl.freezeAt, area);
      // Where the top of their head is, from the top of the picture.
      expect(0.5 + (area.y - y) * scale).toBeGreaterThan(0.08);
    }
  });

  it('works from less film too', () => {
    const short = timelineFor(SHOT, SHOT - 500, SHOT + 200)!;
    for (const t of takesOf(short)) expect(t.from >= 0 && t.to > t.from).toBe(true);
    expect(takesLength(takesOf(short))).toBeGreaterThan(1);
  });
});

describe('a saved film', () => {
  it('comes back as it went in', () => {
    class Chunk {
      type: string; timestamp: number; private bytes: Uint8Array;
      constructor(o: { type: string; timestamp: number; data: ArrayBuffer }) { this.type = o.type; this.timestamp = o.timestamp; this.bytes = new Uint8Array(o.data); }
      get byteLength() { return this.bytes.length; }
      copyTo(to: ArrayBuffer) { new Uint8Array(to).set(this.bytes); }
    }
    (globalThis as { EncodedVideoChunk?: unknown }).EncodedVideoChunk = Chunk;
    const data = (n: number) => new Uint8Array([n, 2, 3, n * 2]).buffer;
    const footage = { config: { codec: 'avc1.42E01F', codedWidth: 720 }, chunks: [1, 2, 3].map((n) => ({ at: n * 33.3, key: n === 1, data: new Chunk({ type: n === 1 ? 'key' : 'delta', timestamp: n * 33_300, data: data(n) }) as unknown as EncodedVideoChunk })) };
    const back = unpack(structuredClone(pack(footage)));
    expect(back).toEqual(footage);
    expect(pack(back)).toEqual(pack(footage));
  });
});
