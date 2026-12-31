import { describe, expect, it } from 'vitest';
import { dayOf, dayRankOf } from '../../src/clips/api.ts';
import { BUILDS, SCREEN, flight } from '../../src/ui/showcase/blocks.ts';
import { onto, type Point } from '../../src/ui/showcase/corners.ts';
import { towards, wanted } from '../../src/ui/showcase/pace.ts';

describe('the buildings', () => {
  for (const build of BUILDS) {
    const { blocks, screen, width, height } = build(1);
    it(`${build.name}: stands on the ground, upright, and light enough for a phone`, () => {
      expect(Math.min(...blocks.map((b) => b.at[1] - b.size[1] / 2))).toBeGreaterThanOrEqual(-1e-6);
      expect(height).toBeGreaterThan(width);
      expect(blocks.length).toBeGreaterThan(250);
      expect(blocks.length).toBeLessThan(1200);
      expect(blocks.every((b) => b.size.every((s) => s > 0) && b.at.every(Number.isFinite))).toBe(true);
    });

    it(`${build.name}: only small things stand in front of the screen`, () => {
      const [x, y, z] = screen;
      const covered = blocks.filter((b) => b.at[2] + b.size[2] / 2 > z + 0.01).reduce((sum, b) => {
        const over = (i: 0 | 1, mid: number, size: number) => Math.max(0, Math.min(b.at[i] + b.size[i] / 2, mid + size / 2) - Math.max(b.at[i] - b.size[i] / 2, mid - size / 2));
        return sum + over(0, x, SCREEN.w) * over(1, y, SCREEN.h);
      }, 0);
      expect(covered / (SCREEN.w * SCREEN.h)).toBeLessThan(0.05);
    });

    it(`${build.name}: is the same every time, and its sign isn't`, () => {
      expect(build(1).blocks).toEqual(blocks);
      expect(build('aim').blocks).not.toEqual(blocks);
    });

    it(`${build.name}: goes up from the ground, and every block has landed in time`, () => {
      const plan = flight(blocks, height), low = plan.filter((_, i) => blocks[i].at[1] < height * 0.2), high = plan.filter((_, i) => blocks[i].at[1] > height * 0.8);
      const mean = (list: typeof plan) => list.reduce((s, p) => s + p.delay, 0) / list.length;
      expect(mean(low)).toBeLessThan(mean(high) - 0.4);
      expect(Math.max(...plan.map((p) => p.delay))).toBeLessThan(0.93);
    });
  }
});

describe('scrolling', () => {
  it('has one building whole and nothing else at each stop', () => {
    for (let at = 0; at < 3; at++) {
      for (let i = 0; i < 3; i++) {
        const { built, gone } = wanted(at, i, 3);
        if (i === at) expect([built, gone]).toEqual([1, 0]);
        else expect(built === 0 || gone === 1).toBe(true);
      }
    }
  });
  it('starts the first one while it scrolls in, and never takes the last one apart', () => {
    expect(wanted(-1, 0, 3).built).toBe(0);
    expect(wanted(-0.5, 0, 3).built).toBeCloseTo(0.5, 1);
    expect(wanted(5, 2, 3)).toEqual({ built: 1, gone: 0 });
    expect(wanted(5, 0, 1)).toEqual({ built: 1, gone: 0 });
  });
  it("doesn't skip ahead", () => {
    expect(towards(0, 1, 0.1)).toBe(0.1);
    expect(towards(1, 0, 0.1)).toBe(0.9);
    expect(towards(0.95, 1, 0.1)).toBe(1);
  });
});

describe('putting a clip on a tilted screen', () => {
  const [w, h] = [288, 512];
  /** Where the matrix takes a point of the box, as a browser would. */
  const through = (css: string, [x, y]: Point): Point => {
    const m = css.slice(9, -1).split(',').map(Number), k = m[3] * x + m[7] * y + m[15];
    return [(m[0] * x + m[4] * y + m[12]) / k, (m[1] * x + m[5] * y + m[13]) / k];
  };
  it('takes the four corners where they belong', () => {
    for (const to of [
      [[0, 0], [w, 0], [w, h], [0, h]],
      [[50, 40], [190, 62], [186, 300], [48, 330]],
      [[210.5, 80], [300, 71], [304, 260], [208, 240]],
    ] as [Point, Point, Point, Point][]) {
      const css = onto([w, h], to);
      ([[0, 0], [w, 0], [w, h], [0, h]] as Point[]).forEach((corner, i) => {
        const [x, y] = through(css, corner);
        expect(x).toBeCloseTo(to[i][0], 0);
        expect(y).toBeCloseTo(to[i][1], 0);
      });
    }
  });
});

describe('the top clips of the day', () => {
  it('starts a day in the North American night, so an evening stays together', () => {
    const evening = Date.UTC(2026, 11, 29, 23), later = Date.UTC(2026, 11, 30, 5), morning = Date.UTC(2026, 11, 30, 15);
    expect(dayOf(evening)).toBe(dayOf(later));
    expect(dayOf(morning)).toBe(dayOf(later) + 1);
  });
  it('puts today above any number of upvotes from before', () => {
    const today = Date.UTC(2026, 11, 29, 20), before = today - 86_400_000;
    expect([dayRankOf(before, 5000), dayRankOf(today, 0), dayRankOf(today, 3)].sort((a, b) => b - a)).toEqual([dayRankOf(today, 3), dayRankOf(today, 0), dayRankOf(before, 5000)]);
  });
});
