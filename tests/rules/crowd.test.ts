// Who counts as a player, what counts as a game, and who is online.
import { afterAll, beforeAll, beforeEach, describe, it, expect } from 'vitest';
import { INC, TS, admin, assertFails, assertSucceeds, db, reset, seedGame, setup, teardown } from './harness.ts';

// @ts-expect-error: a plain .mjs script, no type declarations
const { countPlayers } = await import('../../scripts/count-players.mjs');

const ID = '-Nabcdefghijklmnopqr', OTHER = '-Nabcdefghijklmnopqs';
const counted = (uid: string, code: unknown = 'ABCD', played: unknown = INC) => db(uid).ref('crowd').update({ played, [`who/${uid}`]: code });
/** Says that the match in `code` which started at `at` has been played. */
const game = (uid: string, at: unknown, code = 'ABCD', games: unknown = INC, latest: unknown = code) => db(uid).ref('crowd').update({ games, latest, [`counted/${code}`]: at });
const started = () => read('games/ABCD/meta/startAt') as Promise<number>;
const here = (uid: string, id = ID, at: unknown = TS, as = uid) => db(uid).ref('crowd').update({ [`online/${id}`]: at, [`phones/${id}`]: as });
const leave = (uid: string, id = ID) => db(uid).ref('crowd').update({ [`online/${id}`]: null, [`phones/${id}`]: null });
const read = async (path: string) => {
  let v: unknown;
  await admin(async (d) => { v = (await d.ref(path).get()).val(); });
  return v;
};

beforeAll(async () => { await setup(); });
afterAll(teardown);
beforeEach(reset);

describe('who has played', () => {
  it('counts each player of a started match once', async () => {
    await seedGame('live');
    await assertSucceeds(counted('ann'));
    await assertSucceeds(counted('bob'));
    expect(await read('crowd/played')).toBe(2);
    await assertFails(counted('ann'));
    expect(await read('crowd/played')).toBe(2);
  });
  it('counts both when they do it at the same moment', async () => {
    await seedGame('live');
    await Promise.all([assertSucceeds(counted('ann')), assertSucceeds(counted('bob'))]);
    expect(await read('crowd/played')).toBe(2);
  });
  it('goes on from a number that is there already', async () => {
    await seedGame('live');
    await admin((d) => d.ref('crowd/played').set(1203));
    await assertSucceeds(counted('ann'));
    expect(await read('crowd/played')).toBe(1204);
  });
  it('does not count a lobby, a match that is over, or one that is not there', async () => {
    await seedGame('lobby');
    await assertFails(counted('ann'));
    await seedGame('ended');
    await assertFails(counted('ann'));
    await assertFails(counted('ann', 'WXYZ'));
    await assertFails(counted('ann', 'no/such'));
  });
  it('does not count someone else, or a stranger to the match', async () => {
    await seedGame('live');
    await assertFails(counted('eve'));
    await assertFails(db('eve').ref('crowd').update({ played: INC, 'who/ann': 'ABCD' }));
    await assertFails(db(null).ref('crowd').update({ played: INC, 'who/ann': 'ABCD' }));
  });
  it('only goes up by one, with the phone that did it', async () => {
    await seedGame('live');
    await assertFails(counted('ann', 'ABCD', 50));
    await assertFails(counted('ann', 'ABCD', 0));
    await assertFails(counted('ann', 'ABCD', null));
    await assertFails(db('ann').ref('crowd/played').set(1));
    await assertFails(db('ann').ref('crowd/who/ann').set('ABCD'));
    await assertSucceeds(counted('ann'));
    await assertFails(db('ann').ref('crowd/who/ann').remove());
    await assertFails(db('bob').ref('crowd/played').remove());
  });
  it('shows everyone the number, and nobody else who it was', async () => {
    await seedGame('live');
    await counted('ann');
    await assertSucceeds(db('eve').ref('crowd/played').get());
    await assertSucceeds(db('ann').ref('crowd/who/ann').get());
    await assertFails(db('eve').ref('crowd/who/ann').get());
    await assertFails(db('eve').ref('crowd/who').get());
    await assertFails(db('eve').ref('crowd').get());
    await assertFails(db(null).ref('crowd/played').get());
  });
});

describe('how many games', () => {
  it('counts a match once, whoever says so, and again after Play again', async () => {
    await seedGame('live');
    const at = await started();
    await assertSucceeds(game('ann', at));
    await assertFails(game('ann', at));
    await assertFails(game('bob', at));
    expect(await read('crowd/games')).toBe(1);
    await admin((d) => d.ref('games/ABCD/meta/startAt').set(at + 90_000));
    await assertFails(game('ann', at));
    await assertSucceeds(game('ann', at + 90_000));
    expect(await read('crowd/games')).toBe(2);
  });
  it('counts one when both say it at the same moment', async () => {
    await seedGame('live');
    const at = await started(), done = await Promise.allSettled([game('ann', at), game('bob', at)]);
    expect(done.map((d) => d.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await read('crowd/games')).toBe(1);
  });
  it('counts two matches that start at the same moment', async () => {
    await seedGame('live');
    const abcd = (await read('games/ABCD')) as { meta: { startAt: number } };
    await admin((d) => d.ref('games/EFGH').set(abcd));
    await Promise.all([assertSucceeds(game('ann', abcd.meta.startAt)), assertSucceeds(game('bob', abcd.meta.startAt, 'EFGH'))]);
    expect(await read('crowd/games')).toBe(2);
  });
  it('does not count a lobby, a match that is over, or one that is not there', async () => {
    await seedGame('lobby');
    await assertFails(game('ann', Date.now()));
    await seedGame('ended');
    await assertFails(game('ann', await started()));
    await assertFails(game('ann', Date.now(), 'WXYZ'));
  });
  it('takes nothing from someone without a seat, or with another time', async () => {
    await seedGame('live');
    const at = await started();
    await assertFails(game('eve', at));
    await assertFails(game('ann', at + 1));
    await assertFails(game('ann', null));
  });
  it('only goes up by one, with the match that was played', async () => {
    await seedGame('live');
    const at = await started();
    await assertFails(game('ann', at, 'ABCD', 50));
    await assertFails(game('ann', at, 'ABCD', null));
    await assertFails(game('ann', at, 'ABCD', INC, 'WXYZ'));
    await assertFails(db('ann').ref('crowd/games').set(1));
    await assertFails(db('ann').ref('crowd').update({ games: INC, latest: 'ABCD' }));
    await assertFails(db('ann').ref('crowd/counted/ABCD').set(at));
    await assertFails(db('ann').ref('crowd/latest').set('ABCD'));
    await assertSucceeds(game('ann', at));
    // And not by pointing at one that's counted already.
    await assertFails(db('ann').ref('crowd').update({ games: INC, latest: 'ABCD' }));
    for (const path of ['games', 'latest', 'counted/ABCD']) await assertFails(db('ann').ref(`crowd/${path}`).remove());
  });
  it('shows everyone the number, and only its players when a match was', async () => {
    await seedGame('live');
    await game('ann', await started());
    await assertSucceeds(db('eve').ref('crowd/games').get());
    await assertSucceeds(db('bob').ref('crowd/counted/ABCD').get());
    await assertFails(db('eve').ref('crowd/counted/ABCD').get());
    await assertFails(db('ann').ref('crowd/counted').get());
  });
  it("goes on from the earlier ones, and doesn't count those again", async () => {
    await seedGame('live');
    await admin(async (d) => d.ref('crowd').update(countPlayers({ ABCD: await read('games/ABCD') }, { played: 3, games: 8 })));
    expect([await read('crowd/played'), await read('crowd/games')]).toEqual([5, 9]);
    const at = await started();
    await assertFails(game('ann', at));
    await assertFails(counted('ann'));
    await admin((d) => d.ref('games/ABCD/meta/startAt').set(at + 90_000));
    await assertSucceeds(game('ann', at + 90_000));
    expect(await read('crowd/games')).toBe(10);
  });
});

describe('who is online', () => {
  it('lets a phone say that it is here, say it again, and leave', async () => {
    await assertSucceeds(here('ann'));
    await assertSucceeds(here('ann'));
    await assertSucceeds(here('bob', OTHER));
    expect(Object.keys((await read('crowd/online')) as object)).toHaveLength(2);
    await assertSucceeds(leave('ann'));
    expect(Object.keys((await read('crowd/online')) as object)).toEqual([OTHER]);
    expect(Object.keys((await read('crowd/phones')) as object)).toEqual([OTHER]);
  });
  it('goes away in either order, as the server does it when a phone drops', async () => {
    for (const order of [['phones', 'online'], ['online', 'phones']]) {
      await here('ann');
      for (const list of order) await assertSucceeds(db('ann').ref(`crowd/${list}/${ID}`).remove());
      expect(await read('crowd')).toBe(null);
    }
  });
  it("can't touch someone else's", async () => {
    await here('ann');
    await assertFails(leave('bob'));
    await assertFails(here('bob'));
    await assertFails(db('bob').ref(`crowd/online/${ID}`).remove());
    await assertFails(here('bob', OTHER, TS, 'ann'));
  });
  it('takes only the time it is now, both halves together, under a real id', async () => {
    await assertFails(here('ann', ID, Date.now() + 1e9));
    await assertFails(here('ann', 'x'));
    await assertFails(db('ann').ref(`crowd/online/${ID}`).set(TS));
    await assertFails(db('ann').ref(`crowd/phones/${ID}`).set('ann'));
    await assertFails(here(null as never));
  });
  it('shows everyone how many, and nobody whose they are', async () => {
    await here('ann');
    await assertSucceeds(db('eve').ref('crowd/online').get());
    await assertFails(db('eve').ref('crowd/phones').get());
    await assertFails(db('ann').ref(`crowd/phones/${ID}`).get());
    await assertFails(db(null).ref('crowd/online').get());
  });
});
