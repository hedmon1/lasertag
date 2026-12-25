import { describe, expect, it } from 'vitest';
import { CAPTION_MAX, captionsFor, cleanCaption, factsOf, type CaptionFacts, type KillMoment } from '../../src/game/captions.ts';
import type { ShotRecord } from '../../src/game/score.ts';
import { challenger } from '../../src/ui/router.ts';

/** A kill with nothing to say about it. */
const plain: CaptionFacts = {
  via: 'gun', head: false, distanceM: 5, aliveS: 40, fired: 3, hits: 1, threw: false, hp: 100, streak: 1, first: false, payback: false, flashed: false,
};
const of = (f: Partial<CaptionFacts>) => captionsFor({ ...plain, ...f });

describe('captions', () => {
  it('always gives three different ones that fit', () => {
    const some = [plain, { ...plain, distanceM: null, fired: null }, { ...plain, distanceM: 24, aliveS: 0.2, fired: 30, hits: 0, hp: 3, streak: 12, first: true, head: true, flashed: true, payback: true }];
    for (const f of some) {
      const list = captionsFor(f);
      expect(new Set(list).size).toBe(3);
      for (const text of list) expect(cleanCaption(text)).toBe(text);
    }
    expect(of({})).toEqual(['Caught on camera', 'Better luck next time', 'No hard feelings']);
  });

  it('says what happened, and only then', () => {
    const cases: [Partial<CaptionFacts>, string, Partial<CaptionFacts>][] = [
      [{ distanceM: 14.2 }, 'Got you from 14 m', { distanceM: 9.4 }],
      [{ aliveS: 4.3 }, 'Lasted 4 seconds', { aliveS: 16 }],
      [{ aliveS: 0.9 }, 'Lasted 1 second', { aliveS: 16 }],
      [{ fired: 0 }, 'Never fired back', { fired: 1 }],
      [{ fired: 12, hits: 0 }, 'Fired 12 times, hit nothing', { fired: 12, hits: 1 }],
      [{ hp: 7 }, 'I had 7 HP left', { hp: 30 }],
      [{ streak: 3 }, '3 in a row', { streak: 2 }],
      [{ payback: true }, 'Payback', { payback: false }],
      [{ flashed: true }, 'Never saw it coming', { flashed: false }],
      [{ via: 'grenade' }, 'Should have moved', { via: 'gun' }],
      [{ head: true }, 'Should have ducked', { head: false }],
      [{ distanceM: 1.6 }, 'Point blank', { distanceM: 1.6, via: 'grenade' }],
      [{ first: true }, 'First kill of the match', { first: false }],
    ];
    for (const [yes, text, no] of cases) {
      expect(of(yes), text).toContain(text);
      expect(of(no), text).not.toContain(text);
    }
  });

  it("doesn't claim what this phone can't know, or what wasn't fair to ask", () => {
    expect(of({ fired: null })).not.toContain('Never fired back');
    expect(of({ fired: 0, threw: true })).not.toContain('Never fired back');
    expect(of({ fired: 0, aliveS: 2 })).not.toContain('Never fired back');
    expect(of({ hp: 0 }).join()).not.toContain('HP');
    expect(of({ distanceM: null }).join()).not.toMatch(/ m\b|Point blank/);
  });

  it('puts the best one first', () => {
    expect(of({ distanceM: 22, head: true, first: true })[0]).toBe('Got you from 22 m');
    expect(of({ fired: 20, hits: 0, head: true })[0]).toBe('Fired 20 times, hit nothing');
    expect(of({ aliveS: 4, head: true })[0]).toBe('Lasted 4 seconds');
  });
});

describe('the facts of a kill', () => {
  let n = 0;
  const shot = (by: string, target: string, at: number, kill = false): ShotRecord =>
    ({ id: `s${n++}`, by, target, at, damage: 25, distanceM: 4, kill }) as Partial<ShotRecord> as ShotRecord;
  const moment = (over: Partial<KillMoment>): KillMoment => ({
    me: 'ann', target: 'bob', shotId: 'last', via: 'gun', head: false, distanceM: 4, hp: 60, now: 100_000, startAt: 10_000,
    shots: [], flashes: [], them: { life: { spawnAt: 0 }, fired: 9 }, firedBefore: 0, ...over,
  });

  it('counts their life from the start of the match, or from when they came back', () => {
    expect(factsOf(moment({})).aliveS).toBe(90);
    expect(factsOf(moment({ them: { life: { spawnAt: 96_000 }, fired: 9 }, firedBefore: 7 }))).toMatchObject({ aliveS: 4, fired: 2 });
    // The server's clock can be a little ahead of this phone's.
    expect(factsOf(moment({ them: { life: { spawnAt: 100_200 }, fired: 9 } })).aliveS).toBe(0);
  });

  it('only counts hits and throws from that life', () => {
    const shots = [shot('bob', 'ann', 50_000), shot('bob', 'ann', 97_000), shot('ann', 'bob', 98_000)];
    const them = { life: { spawnAt: 96_000 }, fired: 9, lastFlashAt: 60_000 };
    expect(factsOf(moment({ shots, them }))).toMatchObject({ hits: 1, threw: false });
    expect(factsOf(moment({ shots, them: { ...them, lastGrenadeAt: 97_500 } })).threw).toBe(true);
  });

  it('counts kills in a row, whether or not this one is in the list yet', () => {
    const shots = [shot('ann', 'bob', 20_000, true), shot('bob', 'ann', 30_000, true), shot('ann', 'bob', 40_000, true), shot('ann', 'bob', 50_000, true)];
    expect(factsOf(moment({ shots }))).toMatchObject({ streak: 3, first: false, payback: false });
    const last = { ...shot('ann', 'bob', 100_000, true), id: 'last' };
    expect(factsOf(moment({ shots: [...shots, last] })).streak).toBe(3);
    expect(factsOf(moment({ shots: [last] })).first).toBe(true);
  });

  it('knows payback and a flashbang still working', () => {
    expect(factsOf(moment({ shots: [shot('bob', 'ann', 30_000, true)] }))).toMatchObject({ payback: true, streak: 1 });
    expect(factsOf(moment({ flashes: [{ by: 'ann', target: 'bob', at: 98_000 }] })).flashed).toBe(true);
    expect(factsOf(moment({ flashes: [{ by: 'ann', target: 'bob', at: 90_000 }] })).flashed).toBe(false);
    expect(factsOf(moment({ flashes: [{ by: 'bob', target: 'ann', at: 98_000 }] })).flashed).toBe(false);
  });

  it("doesn't know how often they fired if this phone just came back", () => {
    expect(factsOf(moment({ firedBefore: null })).fired).toBeNull();
  });
});

describe('words other people see', () => {
  it('tidies a caption', () => {
    expect(cleanCaption('  two \n lines\u202e  ')).toBe('two lines');
    expect(cleanCaption('   ')).toBe('');
    expect([...cleanCaption('é'.repeat(80))]).toHaveLength(CAPTION_MAX);
    expect(cleanCaption('👩‍🚀 up')).toBe('👩‍🚀 up');
  });

  it('reads the name in a challenge link, however odd', () => {
    expect(challenger('Ann')).toBe('Ann');
    expect(challenger(encodeURIComponent('Zoë & Co?'))).toBe('Zoë & Co?');
    expect(challenger('%E0%A4%A')).toBe('');
    expect(challenger(undefined)).toBe('');
    expect(challenger(encodeURIComponent('a\u202eb\n c'))).toBe('a b c');
    expect(challenger('x'.repeat(50))).toHaveLength(16);
  });
});
