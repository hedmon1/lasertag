// The server's rules for a game in rounds: the break after a kill, and both starting again at once.
// Ann hosts (seat 0) against Bob (seat 1). In these, Ann has just got Bob.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RULES_FOR } from '../../src/game/rules.ts';
import { ROUNDS } from '../../src/game/rounds.ts';
import { TS, admin, assertFails, assertSucceeds, db, flashUpdate, hitUpdate, life, player, read, reset, seedGame, setup, teardown } from './harness.ts';

beforeAll(setup);
afterAll(teardown);
beforeEach(reset);

const G = 'games/ABCD';
const BREAK = ROUNDS.rules.respawnMs, COUNT = ROUNDS.countMs;
const annLife = life({ hp: 40, seq: 6, shot: 's3' });
const down = (ago: number) => life({ hp: 0, alive: false, seq: 4, shot: 's4', diedAt: Date.now() - ago });

/** Bob went down `ago` ms ago. `next`: how long ago each tapped Continue. */
async function seedBreak(ago: number, next: Record<string, number> = {}, over: { ann?: object; bob?: object; mode?: 'rounds' | 'match' } = {}) {
  await seedGame('live', {
    players: { ann: player('Ann', 0, { life: annLife, ...over.ann }), bob: player('Bob', 1, { life: down(ago), ...over.bob }) },
    next: { s4: Object.fromEntries(Object.entries(next).map(([uid, t]) => [uid, Date.now() - t])) },
  });
  await admin((d) => d.ref(`${G}/meta/rules`).set(RULES_FOR[over.mode ?? 'rounds']));
}
const fresh = (seq: number, over = {}) => ({ hp: 100, alive: true, seq, shot: '', diedAt: 0, spawnAt: TS, ...over });
const nextRound = (over: Record<string, unknown> = {}) => ({ 'players/ann/life': fresh(7), 'players/bob/life': fresh(5), ...over });

describe('choosing rounds', () => {
  it('can be what a new game starts with, and nobody is protected in it', async () => {
    const meta = { host: 'ann', state: 'lobby', createdAt: TS };
    await assertSucceeds(db('ann').ref(`${G}/meta`).set({ ...meta, rules: RULES_FOR.rounds }));
    await assertFails(db('ann').ref('games/ABCE/meta').set({ ...meta, rules: { ...RULES_FOR.rounds, protectMs: 2000 } }));
    await assertFails(db('ann').ref('games/ABCE/meta').set({ ...meta, rules: { ...RULES_FOR.match, protectMs: 0 } }));
  });

  it('lets the host switch between all three in the lobby', async () => {
    await seedGame('lobby');
    for (const mode of ['rounds', 'duel', 'match', 'rounds'] as const) {
      await assertSucceeds(db('ann').ref(`${G}/meta`).update(Object.fromEntries(Object.entries(RULES_FOR[mode]).map(([k, v]) => [`rules/${k}`, v]))));
    }
  });
});

describe('the next round', () => {
  it('starts for both at once, from either phone, when the break and its countdown are over', async () => {
    for (const who of ['ann', 'bob']) {
      await seedBreak(BREAK + COUNT + 200);
      await assertSucceeds(db(who).ref(G).update(nextRound()));
      expect(await read(`${G}/players/ann/life`)).toMatchObject({ hp: 100, alive: true, seq: 7 });
      expect(await read(`${G}/players/bob/life`)).toMatchObject({ hp: 100, alive: true, seq: 5 });
    }
  });

  it("doesn't start early", async () => {
    await seedBreak(BREAK + COUNT - 1500);
    await assertFails(db('bob').ref(G).update(nextRound()));
  });

  it('starts early once both tapped Continue, after the countdown', async () => {
    await seedBreak(6000, { ann: 5000, bob: COUNT + 300 });
    await assertSucceeds(db('ann').ref(G).update(nextRound()));
    await seedBreak(6000, { ann: 5000, bob: COUNT - 1500 });
    await assertFails(db('ann').ref(G).update(nextRound()));
    await seedBreak(6000, { ann: 5000 });
    await assertFails(db('ann').ref(G).update(nextRound()));
  });

  it("only counts a Continue from this break, not from one before", async () => {
    await seedBreak(4000);
    await admin((d) => d.ref(`${G}/next`).set({ s1: { ann: Date.now() - 60_000, bob: Date.now() - 60_000 } }));
    await assertFails(db('ann').ref(G).update(nextRound()));
  });

  it('takes both players in one write, so nobody heals alone', async () => {
    await seedBreak(BREAK + COUNT + 200);
    await assertFails(db('ann').ref(`${G}/players/ann/life`).set(fresh(7)));
    await assertFails(db('bob').ref(`${G}/players/bob/life`).set(fresh(5)));
  });

  it("can't be started twice, or while nobody is down", async () => {
    await seedBreak(BREAK + COUNT + 200);
    await assertSucceeds(db('bob').ref(G).update(nextRound()));
    await assertFails(db('ann').ref(G).update({ 'players/ann/life': fresh(8), 'players/bob/life': fresh(6) }));
  });

  it('gives full health and nothing else', async () => {
    await seedBreak(BREAK + COUNT + 200);
    await assertFails(db('ann').ref(G).update(nextRound({ 'players/ann/life': fresh(7, { hp: 500 }) })));
    await assertFails(db('ann').ref(G).update(nextRound({ 'players/bob/life': fresh(5, { hp: 1 }) })));
    await assertFails(db('ann').ref(G).update(nextRound({ 'players/bob/life': fresh(5, { spawnAt: Date.now() + 60_000 }) })));
    await assertFails(db('ann').ref(G).update(nextRound({ 'players/bob/life': fresh(9) })));
  });

  it('is only for the two playing', async () => {
    await seedBreak(BREAK + COUNT + 200);
    await assertFails(db('eve').ref(G).update(nextRound()));
  });

  it("replaces coming back by yourself, which a match keeps", async () => {
    await seedBreak(BREAK + COUNT + 200);
    await assertFails(db('bob').ref(`${G}/players/bob/life`).set(fresh(5)));
    await seedBreak(BREAK + COUNT + 200, {}, { mode: 'match' });
    await assertSucceeds(db('bob').ref(`${G}/players/bob/life`).set(fresh(5)));
    await seedBreak(BREAK + COUNT + 200, {}, { mode: 'match' });
    await assertFails(db('ann').ref(G).update(nextRound()));
  });
});

describe('Continue', () => {
  it('is said once, for yourself, in the break it is for', async () => {
    await seedBreak(2000);
    await assertFails(db('ann').ref(`${G}/next/s4/bob`).set(TS));
    await assertFails(db('eve').ref(`${G}/next/s4/eve`).set(TS));
    await assertFails(db('ann').ref(`${G}/next/s1/ann`).set(TS));
    await assertFails(db('ann').ref(`${G}/next/s4/ann`).set(1));
    await assertSucceeds(db('ann').ref(`${G}/next/s4/ann`).set(TS));
    await assertFails(db('ann').ref(`${G}/next/s4/ann`).set(TS));
    await assertSucceeds(db('bob').ref(`${G}/next/s4/bob`).set(TS));
    await assertSucceeds(db('bob').ref(`${G}/next`).get());
    await assertFails(db('eve').ref(`${G}/next`).get());
  });

  it("isn't for a game without rounds, or while both are up", async () => {
    await seedBreak(2000, {}, { mode: 'match' });
    await assertFails(db('ann').ref(`${G}/next/s4/ann`).set(TS));
    await seedBreak(2000, {}, { bob: { life: life({ seq: 5, shot: 's4' }) } });
    await assertFails(db('ann').ref(`${G}/next/s4/ann`).set(TS));
  });

  it('is cleared by the host for the next game', async () => {
    await seedBreak(2000, { ann: 500 });
    await assertFails(db('ann').ref(`${G}/next`).remove());
    await admin((d) => d.ref(`${G}/meta/state`).set('ended'));
    await assertSucceeds(db('ann').ref(`${G}/next`).remove());
  });
});

describe('playing a round', () => {
  it('starts with a hit that counts at once', async () => {
    const now = Date.now(), bob = life({ seq: 5, spawnAt: now - 50 });
    await seedBreak(0, {}, { ann: { life: life({ seq: 7, spawnAt: now - 50 }) }, bob: { life: bob } });
    await assertSucceeds(db('ann').ref(G).update(hitUpdate('ann', 'bob', 's9', bob)));
  });

  it("can't be hit in a break", async () => {
    await seedBreak(2000);
    await assertFails(db('bob').ref(G).update(hitUpdate('bob', 'ann', 's9', annLife)));
    await assertFails(db('ann').ref(G).update(hitUpdate('ann', 'bob', 's9', down(2000))));
  });

  it('comes with a fresh flashbang and grenade', async () => {
    const now = Date.now();
    // Thrown 5 seconds ago, in the last round, and just now, in this one.
    for (const [thrown, ok] of [[now - 5000, true], [now - 500, false]] as const) {
      await seedBreak(0, {}, {
        ann: { life: life({ seq: 7, spawnAt: now - 1000 }), lastFlashAt: thrown, lastGrenadeAt: thrown },
        bob: { life: life({ seq: 5, spawnAt: now - 1000 }) },
      });
      const want = ok ? assertSucceeds : assertFails;
      await want(db('ann').ref(G).update(flashUpdate('ann', 'bob', 'f9')));
      await want(db('ann').ref(`${G}/players/ann/lastGrenadeAt`).set(TS));
    }
  });
});
