// The server's rules for Quick Draw. Ann hosts (seat 0) against Bob (seat 1).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DUEL } from '../../src/game/duel.ts';
import {
  RULES, TS, admin, assertFails, assertSucceeds, db, flashUpdate, grenadeHit, gunDoc, hitUpdate, life, read, reset, seedGame, setup, teardown,
} from './harness.ts';

beforeAll(setup);
afterAll(teardown);
beforeEach(reset);

const G = 'games/ABCD';
const BOTH = { ann: true, bob: true };
const DUEL_RULES = { ...RULES, ...DUEL.rules, mode: 'duel' };
const walk = DUEL.steps * DUEL.stepMs;

/** A duel under way, with these rounds. */
async function seedDuel(duel: Record<string, unknown> = {}, state: 'live' | 'ended' = 'live') {
  await seedGame(state, { duel });
  await admin((d) => d.ref(`${G}/meta/rules`).set(DUEL_RULES));
}
/** A round whose DRAW was `ago` ms ago (or is still to come, below 0). */
const round = (ago: number, over: Record<string, unknown> = {}) => {
  const drawAt = Date.now() - ago;
  return { ready: BOTH, startAt: drawAt - walk - 3000, drawAt, ...over };
};
/** The write for a hit that wins round `n`. */
const win = (by: string, target: string, id: string, n: number, over: Parameters<typeof hitUpdate>[4] = {}) => ({
  ...hitUpdate(by, target, id, life(), { damage: 100, ...over, shot: { round: n, draw: 400, ...over.shot } }),
  [`duel/${n}/shot`]: id,
});
const times = (lead = 2000, wait = 3000) => {
  const startAt = Date.now() + lead;
  return { startAt, drawAt: startAt + walk + wait };
};

describe('choosing Quick Draw', () => {
  it('lets the host choose it in the lobby, and nothing else as a mode', async () => {
    await seedGame('lobby');
    await assertSucceeds(db('ann').ref(`${G}/meta`).update({ 'rules/mode': 'duel', 'rules/killLimit': 3 }));
    await assertSucceeds(db('ann').ref(`${G}/meta/rules/mode`).set('match'));
    await assertFails(db('ann').ref(`${G}/meta/rules/mode`).set('zombies'));
    await assertFails(db('bob').ref(`${G}/meta/rules/mode`).set('duel'));
  });

  it('keeps the mode for the whole game: not changed, not taken away, not added', async () => {
    await seedDuel();
    await assertFails(db('ann').ref(`${G}/meta/rules/mode`).set('match'));
    await assertFails(db('ann').ref(`${G}/meta/rules/mode`).remove());
    await seedGame('live');
    await assertFails(db('ann').ref(`${G}/meta/rules/mode`).set('duel'));
  });
});

describe('starting a round', () => {
  it('takes both players, each for themselves', async () => {
    await seedDuel();
    await assertFails(db('ann').ref(`${G}/duel/1/ready/bob`).set(true));
    await assertSucceeds(db('ann').ref(`${G}/duel/1/ready/ann`).set(true));
    await assertFails(db('ann').ref(`${G}/duel/1`).update(times()));
    await assertSucceeds(db('bob').ref(`${G}/duel/1/ready/bob`).set(true));
    await assertFails(db('bob').ref(`${G}/duel/1`).update(times()));
    await assertSucceeds(db('ann').ref(`${G}/duel/1`).update(times()));
  });

  it('only takes a full walk and a wait in range, once', async () => {
    await seedDuel({ '1': { ready: BOTH } });
    const start = db('ann').ref(`${G}/duel/1`);
    await assertFails(start.update(times(2000, DUEL.waitMs.min - 1)));
    await assertFails(start.update(times(2000, DUEL.waitMs.max + 1)));
    await assertFails(start.update(times(-3000)));
    await assertFails(start.update(times(9000)));
    await assertFails(start.update({ startAt: times().startAt }));
    await assertFails(start.update({ drawAt: times().drawAt }));
    await assertSucceeds(start.update(times()));
    await assertFails(start.update(times()));
    await assertFails(db('bob').ref(`${G}/duel/1/ready/cat`).set(true));
  });

  it('lets a phone set its clock by its own stamp, and only the real time', async () => {
    await seedDuel();
    await assertSucceeds(db('ann').ref(`${G}/players/ann/clock`).set(TS));
    await assertFails(db('ann').ref(`${G}/players/ann/clock`).set(12345));
    await assertFails(db('ann').ref(`${G}/players/bob/clock`).set(TS));
  });

  it("isn't part of a match", async () => {
    await seedGame('live');
    await assertFails(db('ann').ref(`${G}/duel/1/ready/ann`).set(true));
  });

  it('is between the two of you', async () => {
    await seedDuel({ '1': round(-3000) });
    await assertSucceeds(db('bob').ref(`${G}/duel`).get());
    await assertFails(db('cat').ref(`${G}/duel`).get());
    await assertFails(db('cat').ref(`${G}/duel/2/ready/cat`).set(true));
  });
});

describe('a hit in a duel', () => {
  it('wins the round with any gun, wherever it lands', async () => {
    await seedDuel({ '1': round(500) });
    await assertSucceeds(db('bob').ref(G).update(win('bob', 'ann', 's1', 1)));
    expect(await read(`${G}/players/ann/life`)).toMatchObject({ hp: 0, alive: false });
    expect(await read(`${G}/duel/1/shot`)).toBe('s1');

    await seedDuel({ '1': round(500) });
    await admin((d) => d.ref(`${G}/players/bob/gun`).set(gunDoc('stinger')));
    await assertSucceeds(db('bob').ref(G).update(win('bob', 'ann', 's1', 1, { with: 'stinger', head: true })));
  });

  it("doesn't count before DRAW", async () => {
    await seedDuel({ '1': round(-1500) });
    await assertFails(db('ann').ref(G).update(win('ann', 'bob', 's1', 1)));
    await seedDuel({ '1': { ready: BOTH } });
    await assertFails(db('ann').ref(G).update(win('ann', 'bob', 's1', 1)));
  });

  it('takes everything: a normal hit is refused', async () => {
    await seedDuel({ '1': round(500) });
    const soft = hitUpdate('ann', 'bob', 's1', life(), { shot: { round: 1, draw: 400 } });
    await assertFails(db('ann').ref(G).update({ ...soft, 'duel/1/shot': 's1' }));
  });

  it('has to say which round, how fast, and end that round', async () => {
    await seedDuel({ '1': round(500) });
    const { 'duel/1/shot': _, ...loose } = win('ann', 'bob', 's1', 1);
    await assertFails(db('ann').ref(G).update(loose));
    await assertFails(db('ann').ref(G).update({ ...hitUpdate('ann', 'bob', 's1', life(), { damage: 100 }), 'duel/1/shot': 's1' }));
    await assertFails(db('ann').ref(G).update({ ...win('ann', 'bob', 's1', 1), 'duel/1/shot': 's2' }));
    await assertFails(db('ann').ref(G).update(win('ann', 'bob', 's1', 1, { shot: { draw: 60000 } })));
    await assertFails(db('ann').ref(G).update(win('ann', 'bob', 's1', 1, { shot: { draw: -5 } })));
    await assertFails(db('ann').ref(`${G}/duel/1/shot`).set('s1'));
    await assertSucceeds(db('ann').ref(G).update(win('ann', 'bob', 's1', 1)));
  });

  it('ends a round once: the first to reach the server wins', async () => {
    await seedDuel({ '1': round(500) });
    await assertSucceeds(db('ann').ref(G).update(win('ann', 'bob', 's1', 1)));
    await assertFails(db('bob').ref(G).update(win('bob', 'ann', 's2', 1)));
    // Up again, but that round is over and the next one hasn't begun.
    await admin((d) => d.ref(`${G}/players/bob/life`).set(life()));
    await assertFails(db('bob').ref(G).update(win('bob', 'ann', 's2', 1)));
    await assertFails(db('bob').ref(G).update(win('bob', 'ann', 's2', 2)));
    await admin((d) => d.ref(`${G}/duel/2`).set(round(300)));
    await assertSucceeds(db('bob').ref(G).update(win('bob', 'ann', 's2', 2)));
  });

  it('leaves a match as it was', async () => {
    await seedGame('live');
    await assertSucceeds(db('ann').ref(G).update(hitUpdate('ann', 'bob', 's1', life())));
    await seedGame('live');
    await assertFails(db('ann').ref(G).update(hitUpdate('ann', 'bob', 's1', life(), { damage: 100 })));
    await assertFails(db('ann').ref(G).update(hitUpdate('ann', 'bob', 's1', life(), { shot: { round: 1, draw: 1 } })));
  });

  it('is with guns only', async () => {
    await seedDuel({ '1': round(500) });
    await assertFails(db('ann').ref(G).update(flashUpdate('ann', 'bob', 'f1')));
    await assertFails(db('ann').ref(`${G}/players/ann/lastGrenadeAt`).set(TS));
    const thrownAt = Date.now() - 1500;
    await admin((d) => d.ref(`${G}/players/ann/lastGrenadeAt`).set(thrownAt));
    await assertFails(db('ann').ref(G).update(grenadeHit('ann', 'bob', 'g1', life(), thrownAt)));
    await assertFails(db('ann').ref(G).update({ ...grenadeHit('ann', 'bob', 'g1', life(), thrownAt, { damage: 100, shot: { round: 1, draw: 400 } }), 'duel/1/shot': 'g1' }));
  });
});

describe('a false start', () => {
  it('is yours to own up to, from the first step until just after DRAW', async () => {
    await seedDuel({ '1': round(-2000) });
    await assertFails(db('ann').ref(`${G}/duel/1/foul`).set('bob'));
    await assertSucceeds(db('ann').ref(`${G}/duel/1/foul`).set('ann'));
    await seedDuel({ '1': round(300) });
    await assertSucceeds(db('bob').ref(`${G}/duel/1/foul`).set('bob'));
    await seedDuel({ '1': round(DUEL.foulGraceMs + 500) });
    await assertFails(db('bob').ref(`${G}/duel/1/foul`).set('bob'));
    await seedDuel({ '1': { ready: BOTH } });
    await assertFails(db('bob').ref(`${G}/duel/1/foul`).set('bob'));
  });

  it('ends the round: no shot after it, and no foul after a shot', async () => {
    await seedDuel({ '1': round(300, { foul: 'ann' }) });
    await assertFails(db('bob').ref(G).update(win('bob', 'ann', 's1', 1)));
    await assertFails(db('bob').ref(`${G}/duel/1/foul`).set('bob'));
    await assertFails(db('ann').ref(`${G}/duel/1/foul`).remove());
    await seedDuel({ '1': round(300) });
    await assertSucceeds(db('bob').ref(G).update(win('bob', 'ann', 's1', 1)));
    await assertFails(db('ann').ref(`${G}/duel/1/foul`).set('ann'));
  });
});

describe('after a duel', () => {
  it('lets the host clear the rounds, once it is over', async () => {
    await seedDuel({ '1': round(500, { foul: 'bob' }) });
    await assertFails(db('ann').ref(`${G}/duel`).remove());
    await admin((d) => d.ref(`${G}/meta/state`).set('ended'));
    await assertFails(db('bob').ref(`${G}/duel`).remove());
    await assertSucceeds(db('ann').ref(G).update({ 'meta/state': 'lobby', duel: null }));
  });
});
