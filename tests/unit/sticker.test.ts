// The sticker's cut-out: which spots are the friend you hit, whether it came out well enough, the
// white rim, and the close-up it's cut from. The finished PNG is checked in the browser
// (tests/e2e/clips.mjs).
import { describe, expect, it } from 'vitest';
import type { PersonBox } from '../../src/game/personHit.ts';
import { clips } from '../../src/replay/clips.ts';
import { boundsOf, dieCut, distances, isClean, lift, measure, onlyThem } from '../../src/replay/cutout.ts';
import type { Kill } from '../../src/replay/kill.ts';
import { closeUpOf, findAgain } from '../../src/replay/portrait.ts';

const W = 120, H = 160;
type Rect = [x: number, y: number, w: number, h: number];
const inside = (x: number, y: number, [rx, ry, w, h]: Rect) => x >= rx && x < rx + w && y >= ry && y < ry + h;
/** A mask with these rectangles on it, and `v` in the ones after. */
const mask = (on: Rect[], over: [Rect, number][] = []) =>
  Float32Array.from({ length: W * H }, (_, i) => {
    const x = i % W, y = Math.floor(i / W);
    return over.find(([r]) => inside(x, y, r))?.[1] ?? (on.some((r) => inside(x, y, r)) ? 1 : 0);
  });
const at = (m: Float32Array, x: number, y: number) => m[y * W + x];
const HEAD: Rect = [50, 20, 20, 24], BODY: Rect = [40, 44, 40, 100];
const BOX = { x: 38, y: 18, w: 44, h: 128 };

describe('cutting out the right person', () => {
  it('keeps the one in the box, not the friend beside them', () => {
    const out = onlyThem(mask([HEAD, BODY, [95, 30, 20, 110]]), W, H, BOX);
    expect(at(out, 60, 30)).toBe(1);
    expect(at(out, 60, 100)).toBe(1);
    expect(at(out, 105, 80)).toBe(0);
  });

  it('drops loose bits, but keeps the soft edge', () => {
    const out = onlyThem(mask([HEAD, BODY, [42, 20, 3, 3]], [[[80, 44, 1, 100], 0.4], [[86, 60, 1, 1], 0.4]]), W, H, BOX);
    expect(at(out, 43, 21)).toBe(0);
    expect(at(out, 80, 90)).toBeCloseTo(0.4);
    expect(at(out, 86, 60)).toBe(0);
  });

  it('fills a dark patch on a shirt, and leaves the gap under an arm', () => {
    const out = onlyThem(mask([HEAD, BODY], [[[55, 60, 6, 6], 0.1], [[44, 80, 14, 30], 0]]), W, H, BOX);
    expect(at(out, 57, 63)).toBe(1);
    expect(at(out, 50, 95)).toBe(0);
  });

  it('gives nothing when there is nobody', () => {
    const out = onlyThem(mask([]), W, H, BOX);
    expect(out.every((v) => v === 0)).toBe(true);
    expect(isClean(measure(out, W, BOX))).toBe(false);
  });
});

describe('whether the cut-out is good enough', () => {
  const clean = (m: Float32Array) => isClean(measure(onlyThem(m, W, H, BOX), W, BOX));

  it('takes a whole person', () => {
    expect(clean(mask([HEAD, BODY]))).toBe(true);
    expect(boundsOf(mask([HEAD, BODY]), W)).toEqual({ x: 40, y: 20, w: 40, h: 124 });
  });

  it('refuses one with no head, just a hand, a full rectangle, or mostly guesses', () => {
    expect(clean(mask([BODY]))).toBe(false);
    expect(clean(mask([[45, 90, 10, 12]]))).toBe(false);
    expect(clean(mask([[38, 18, 44, 128]]))).toBe(false);
    expect(clean(mask([HEAD, BODY], [[[40, 70, 40, 74], 0.6]]))).toBe(false);
  });
});

describe('the white rim', () => {
  const S = 80;
  const cut = (on: (x: number, y: number) => boolean) => {
    const px = dieCut((i) => (on(i % S, Math.floor(i / S)) ? 255 : 0), S, S, 6, 2, [5, 4, 15]);
    return (x: number, y: number) => [...px.slice((y * S + x) * 4, (y * S + x) * 4 + 4)];
  };

  it('measures distance exactly', () => {
    const on = new Set([5 * S + 7, 60 * S + 33, 61 * S + 70]);
    const d = distances((i) => on.has(i), S, S);
    for (const i of [0, 777, 3210, 6399]) {
      const best = Math.min(...[...on].map((o) => Math.hypot((o % S) - (i % S), Math.floor(o / S) - Math.floor(i / S))));
      expect(d[i]).toBeCloseTo(best, 3);
    }
  });

  it('is white, then a dark line, then nothing', () => {
    const px = cut((x, y) => inside(x, y, [30, 30, 20, 20]));
    expect(px(40, 40)).toEqual([255, 255, 255, 255]);
    expect(px(40, 26)).toEqual([255, 255, 255, 255]);
    expect(px(40, 23)).toEqual([5, 4, 15, 255]);
    expect(px(40, 20)[3]).toBe(0);
    expect(px(0, 0)[3]).toBe(0);
  });

  it('fills what it closes off, with no line around the filling', () => {
    // A frame with a hole in it.
    const px = cut((x, y) => inside(x, y, [15, 15, 50, 50]) && !inside(x, y, [20, 20, 40, 40]));
    for (let x = 16; x < 64; x++) expect(px(x, 40), `at ${x}`).toEqual([255, 255, 255, 255]);
    expect(px(4, 40)[3]).toBe(0);
  });
});

describe('dark photos', () => {
  const photo = (light: number, n = 400) => Uint8ClampedArray.from({ length: n * 4 }, (_, i) => (i % 4 === 3 ? 255 : light));

  it('are brightened, at most twice over; others are left alone', () => {
    expect(lift(photo(140))).toBeCloseTo(215 / 140, 1);
    expect(lift(photo(30))).toBe(2);
    expect(lift(photo(230))).toBe(1);
  });

  it('are judged by the photo, not by what is see-through', () => {
    const px = photo(120);
    for (let i = 0; i < px.length / 2; i += 4) px.set([255, 255, 255, 0], i);
    expect(lift(px)).toBeCloseTo(215 / 120, 1);
    expect(lift(new Uint8ClampedArray(40))).toBe(1);
  });
});

describe('the close-up of a hit', () => {
  const box = (x: number, y: number, w: number, h: number): PersonBox => ({ x, y, w, h, score: 0.9 });

  it('is a square with room around them, inside the picture', () => {
    const a = closeUpOf(box(900, 400, 100, 300), 1920, 1080);
    expect(a.w).toBeCloseTo(a.h);
    expect(a.h).toBeGreaterThan(300 * 1.25);
    expect(a.x + a.w / 2).toBeCloseTo(950);
    const close = closeUpOf(box(-20, 100, 600, 1900), 1080, 1920);
    expect(close).toEqual({ x: 0, y: 0, w: 1080, h: 1920 });
  });

  it('follows them if they moved since the shot, and ignores anyone else', () => {
    const hit = box(900, 400, 100, 300);
    expect(findAgain(hit, [box(300, 400, 100, 300), box(925, 405, 100, 300)]).x).toBe(925);
    expect(findAgain(hit, [box(300, 400, 100, 300)])).toBe(hit);
    expect(findAgain(hit, [])).toBe(hit);
  });
});

describe('the list of kills', () => {
  const kill = (id: string, at: number): Kill => ({
    id, round: 'ABCD:1', at, when: at, by: 'Ann', target: 'Bob', via: 'gun', gun: 'blip', head: false, distanceM: 4, area: BOX, captions: ["Payback", "Lasted 4 seconds", "Point blank"], photo: null,
    footage: null, portrait: null, gunEvents: [], hits: [], aims: [], sounds: [],
  });

  it('has the kills of a phone that cannot record, without a video', async () => {
    clips.add(kill('one', 1000));
    clips.add(kill('two', 2000));
    expect(clips.all().map((c) => [c.kill.id, c.state])).toEqual([['two', 'none'], ['one', 'none']]);
    clips.markFinal('two');
    expect(clips.all()[0].final).toBe(true);
    await clips.make('two');
    expect(clips.all()[0].state).toBe('none');
  });

  it('is the last twenty, the most a match can give you', () => {
    for (let i = 0; i < 22; i++) clips.add(kill(`k${i}`, 3000 + i));
    expect(clips.all()).toHaveLength(20);
    expect(clips.all()[0].kill.id).toBe('k21');
  });
});
