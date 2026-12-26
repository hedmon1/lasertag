import { describe, expect, it } from 'vitest';
import { duelCaptions } from '../../src/game/captions.ts';
import { DUEL, currentRound, drawTime, resultsOf, roundsOf, stageAt, timesFor } from '../../src/game/duel.ts';
import { finalKill, highlights, isTie, leaderPoints, scoreboard, type ShotRecord } from '../../src/game/score.ts';
import { killLine } from '../../src/replay/kill.ts';

const players = { ann: { name: 'Ann', slot: 0, fired: 3 }, bob: { name: 'Bob', slot: 1, fired: 2 } };
const hit = (id: string, by: string, round: number, draw: number): ShotRecord =>
  ({ id, by, target: by === 'ann' ? 'bob' : 'ann', via: 'ai', gun: 'blip', dist: 6, at: round * 1000, kill: true, round, draw });

describe('rounds', () => {
  it('reads them however the database sends them', () => {
    const one = { ready: { ann: true }, startAt: 5, drawAt: 9, shot: 's1' };
    const want = [{ n: 1, ready: ['ann'], startAt: 5, drawAt: 9, shot: 's1', foul: null }, { n: 2, ready: [], startAt: null, drawAt: null, shot: null, foul: 'bob' }];
    expect(roundsOf({ 2: { foul: 'bob' }, 1: one })).toEqual(want);
    expect(roundsOf([null, one, { foul: 'bob' }])).toEqual(want);
    expect(roundsOf(null)).toEqual([]);
  });

  it('plays the first one without a result, or gets ready for the next', () => {
    expect(currentRound([])).toMatchObject({ n: 1, startAt: null });
    expect(currentRound(roundsOf({ 1: { shot: 's' }, 2: { ready: { ann: true } } }))).toMatchObject({ n: 2, ready: ['ann'] });
    expect(currentRound(roundsOf({ 1: { shot: 's' }, 2: { foul: 'ann' } }))).toMatchObject({ n: 3, ready: [] });
  });

  it('waits a random time after the last step, never shorter or longer than it should', () => {
    for (const random of [0, 0.5, 0.999999]) {
      const { startAt, drawAt } = timesFor(1000, random), wait = drawAt - startAt - DUEL.steps * DUEL.stepMs;
      expect(startAt).toBe(1000 + DUEL.leadMs);
      expect(wait).toBeGreaterThanOrEqual(DUEL.waitMs.min);
      expect(wait).toBeLessThanOrEqual(DUEL.waitMs.max);
    }
  });

  it('counts the steps, waits, then it is DRAW', () => {
    const r = { startAt: 10_000, drawAt: 23_000 };
    expect(stageAt({ startAt: null, drawAt: null }, 5)).toEqual({ stage: 'ready', step: 0 });
    expect(stageAt(r, 9_000)).toEqual({ stage: 'walk', step: 0 });
    expect(stageAt(r, 10_000)).toEqual({ stage: 'walk', step: 1 });
    expect(stageAt(r, 19_999)).toEqual({ stage: 'walk', step: 10 });
    expect(stageAt(r, 20_000)).toEqual({ stage: 'wait', step: 10 });
    expect(stageAt(r, 22_999).stage).toBe('wait');
    expect(stageAt(r, 23_000).stage).toBe('draw');
  });
});

describe('the score of a duel', () => {
  const rounds = roundsOf({ 1: { foul: 'ann' }, 2: { shot: 's2' }, 3: { shot: 's3' }, 4: { ready: { ann: true } } });
  const shots = [hit('s2', 'ann', 2, 640), hit('s3', 'ann', 3, 410)];

  it('gives a round to whoever hit, or to the other one after a false start', () => {
    expect(resultsOf(rounds, shots, players).map((r) => [r.n, r.winner, r.foul])).toEqual([[1, 'bob', true], [2, 'ann', false], [3, 'ann', false]]);
    // The round can arrive a moment before its shot.
    expect(resultsOf(rounds, shots.slice(0, 1), players)).toHaveLength(2);
  });

  it('counts rounds, false starts and the best time', () => {
    const rows = scoreboard(players, shots, resultsOf(rounds, shots, players));
    expect(rows.map((r) => [r.uid, r.points, r.fouls, r.best])).toEqual([['ann', 2, 1, 410], ['bob', 1, 0, null]]);
    expect(leaderPoints(rows)).toBe(2);
    expect(isTie(rows)).toBe(false);
    expect(highlights(players, shots).fastest).toEqual({ by: 'ann', ms: 410 });
  });

  it('a match still goes by kills', () => {
    const rows = scoreboard(players, shots);
    expect(rows.map((r) => [r.points, r.fouls])).toEqual([[2, 0], [0, 0]]);
  });

  it('only has a final kill if a shot won it', () => {
    const of = (raw: object) => {
      const duel = resultsOf(roundsOf(raw), shots, players);
      return finalKill(scoreboard(players, shots, duel), shots, duel)?.id ?? null;
    };
    expect(of({ 1: { foul: 'ann' }, 2: { shot: 's2' }, 3: { shot: 's3' } })).toBe('s3');
    expect(of({ 1: { shot: 's2' }, 2: { shot: 's3' }, 3: { foul: 'bob' } })).toBe(null);
  });
});

describe('what a duel says about it', () => {
  it('gives the time once on a clip', () => {
    const kill = { via: 'gun', gun: 'blip', head: false, distanceM: 6, drawMs: 412 } as const;
    expect(drawTime(412)).toBe('0.41 s');
    expect(killLine(kill, 'Payback')).toBe('Blip, 6 m, 0.41 s after DRAW');
    expect(killLine(kill, '0.41 s after DRAW')).toBe('Blip, 6 m');
  });

  it('only says what is true', () => {
    const f = { head: false, distanceM: 6, fired: 0, payback: false };
    expect(duelCaptions(f, 412)).toEqual(['0.41 s after DRAW', 'Never got a shot off', 'Too slow on the draw']);
    expect(duelCaptions({ ...f, fired: 2 }, 412)).toContain('Took a shot and missed');
    expect(duelCaptions({ ...f, fired: null }, 412).join()).not.toMatch(/shot/);
    expect(duelCaptions(f, 4000).join()).not.toContain('after DRAW');
    expect(new Set(duelCaptions({ ...f, fired: null, distanceM: null }, 9000)).size).toBe(3);
  });
});
