import { describe, expect, it } from 'vitest';
import { HURT, NO_RED, isHeavy, redness, takeHit, type Red } from '../../src/game/hurt.ts';
import { GRENADE } from '../../src/game/grenade.ts';
import { GUNS } from '../../src/game/guns.ts';

/** Plays hits at these times and samples the screen every frame at 60 fps. */
function play(hits: number[], untilMs: number, heavy = false, steady = false) {
  let red: Red = NO_RED;
  const next = [...hits];
  const log: { t: number; r: number }[] = [];
  for (let t = 0; t <= untilMs; t += 1000 / 60) {
    while (next.length && next[0] <= t) red = takeHit(red, next.shift()!, heavy);
    log.push({ t, r: redness(red, t, steady) });
  }
  return log;
}

/** The most flashes (a jump up of 0.1 or more, frame to frame) in any one second. */
function busiestSecond(log: { t: number; r: number }[]): number {
  const jumps = log.filter((x, i) => i > 0 && x.r - log[i - 1].r >= 0.1).map((x) => x.t);
  return Math.max(0, ...jumps.map((t) => jumps.filter((u) => u >= t && u < t + 1000).length));
}

describe('the red screen', () => {
  it('is clear until you are hit', () => {
    expect(redness(NO_RED, 0)).toBe(0);
    expect(redness(NO_RED, 1e9)).toBe(0);
    expect(redness(NO_RED, 1e9, true)).toBe(0);
  });

  it('goes red at once, clears enough to aim within 150 ms, and is gone by 700 ms', () => {
    const red = takeHit(NO_RED, 1000, false);
    expect(redness(red, 1000)).toBeCloseTo(0.75);
    expect(redness(red, 1150)).toBeCloseTo(0.3);
    expect(redness(red, 1400)).toBeLessThan(0.3);
    expect(redness(red, 1700)).toBe(0);
  });

  it('is stronger and longer for a heavy hit', () => {
    const light = takeHit(NO_RED, 0, false), heavy = takeHit(NO_RED, 0, true);
    for (const t of [0, 100, 200, 500, 900]) expect(redness(heavy, t)).toBeGreaterThan(redness(light, t));
    expect(redness(heavy, 1100)).toBe(0);
  });

  it('never flashes more than three times a second, however fast the hits come', () => {
    for (const gap of [40, 70, 100, 130, 200, 250, 300, 420, 480, 500, 520, 660, 900]) {
      const hits = Array.from({ length: Math.ceil(4000 / gap) }, (_, i) => i * gap + 100);
      expect(busiestSecond(play(hits, 5000)), `a hit every ${gap} ms`).toBeLessThanOrEqual(3);
      expect(busiestSecond(play(hits, 5000, true)), `a heavy hit every ${gap} ms`).toBeLessThanOrEqual(3);
    }
  });

  it('stays red through automatic fire, then clears', () => {
    const hits = Array.from({ length: 20 }, (_, i) => i * 100);
    const log = play(hits, 4000);
    expect(Math.min(...log.filter((x) => x.t >= 100 && x.t <= 1900).map((x) => x.r))).toBeGreaterThanOrEqual(0.4);
    expect(log.at(-1)!.r).toBe(0);
  });

  it('is one even tint with reduced motion', () => {
    const levels = new Set(play([0, 100, 200, 1500], 4000, false, true).map((x) => x.r));
    expect([...levels].sort()).toEqual([0, HURT.steady]);
  });
});

describe('heavy hits', () => {
  it('are headshots with any gun, the big guns and both grenade ranges in reach', () => {
    for (const g of GUNS) expect(isHeavy(g.damage * 2, g.damage), `${g.name} headshot`).toBe(true);
    const gun = (id: string) => GUNS.find((g) => g.id === id)!;
    expect(isHeavy(gun('blip').damage, gun('blip').damage)).toBe(false);
    expect(isHeavy(gun('stinger').damage, gun('stinger').damage)).toBe(false);
    expect(isHeavy(gun('longshot').damage, gun('longshot').damage)).toBe(true);
    expect(isHeavy(GRENADE.near.damage, gun('blip').damage)).toBe(true);
  });

  it('pulses the edges on the last hit you can take from the pistol', () => {
    expect(25).toBeLessThanOrEqual(HURT.lowHp);
    expect(50).toBeGreaterThan(HURT.lowHp);
  });
});
