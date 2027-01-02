// Who counts as a player, and who is online.
import { afterAll, beforeAll, beforeEach, describe, it, expect } from 'vitest';
import { INC, TS, admin, assertFails, assertSucceeds, db, reset, seedGame, setup, teardown } from './harness.ts';

const ID = '-Nabcdefghijklmnopqr', OTHER = '-Nabcdefghijklmnopqs';
const counted = (uid: string, code: unknown = 'ABCD', played: unknown = INC) => db(uid).ref('crowd').update({ played, [`who/${uid}`]: code });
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
