// The clips page in the database rules: what a phone may read, and the little it may write. The
// rest is the server's (tests/clips). Run with `npm run test:rules`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TS, admin, assertFails, assertSucceeds, db, grenadeHit, hitUpdate, life, player, read, reset, seedGame, setup, teardown } from './harness.ts';

beforeAll(setup);
afterAll(teardown);
beforeEach(reset);

const G = 'games/ABCD';
const card = (at: number) => ({ by: 'g1', name: 'Annie', caption: 'Payback', at, secs: 8, votes: 0, comments: 0, rank: at, day: at, file: 'abc' });

describe('kills', () => {
  const kill = (by: string, target: string, over = {}) => ({ by, target, at: TS, ...over });
  const weak = { players: { ann: player('Ann', 0), bob: player('Bob', 1, { life: life({ hp: 10 }) }) } };

  it('are kept with the shot that made them, once, and outlive Play again', async () => {
    await seedGame('live', weak);
    const hit = hitUpdate('ann', 'bob', 's1', life({ hp: 10 }));
    await assertSucceeds(db('ann').ref(G).update({ ...hit, 'kills/s1': kill('ann', 'bob') }));
    expect(await read(`${G}/kills/s1`)).toMatchObject({ by: 'ann', target: 'bob' });
    await assertFails(db('ann').ref(`${G}/kills/s1`).set(kill('ann', 'bob')));
    await assertFails(db('ann').ref(`${G}/kills/s1`).remove());
    await admin((d) => d.ref(`${G}/meta/state`).set('ended'));
    await assertSucceeds(db('ann').ref(G).update({ 'meta/state': 'lobby', shots: null, flashes: null, killcams: null, duel: null }));
    expect(await read(`${G}/kills/s1/by`)).toBe('ann');
  });

  it("can't be made up", async () => {
    await seedGame('live', weak);
    // Alone, without a shot.
    await assertFails(db('ann').ref(`${G}/kills/s1`).set(kill('ann', 'bob')));
    const hit = hitUpdate('ann', 'bob', 's1', life({ hp: 10 }));
    for (const wrong of [kill('bob', 'ann'), kill('ann', 'zed'), kill('ann', 'bob', { at: 5 }), kill('ann', 'bob', { extra: 1 })]) await assertFails(db('ann').ref(G).update({ ...hit, 'kills/s1': wrong }));
    await assertFails(db('ann').ref(G).update({ ...hit, 'kills/other': kill('ann', 'bob') }));
    // A shot that didn't kill.
    await admin((d) => d.ref(`${G}/players/bob/life/hp`).set(100));
    await assertFails(db('ann').ref(G).update({ ...hitUpdate('ann', 'bob', 's2', life()), 'kills/s2': kill('ann', 'bob') }));
    // A shot from before.
    await admin((d) => d.ref(`${G}/shots/s3`).set({ by: 'ann', target: 'bob', kill: true }));
    await assertFails(db('ann').ref(`${G}/kills/s3`).set(kill('ann', 'bob')));
  });

  it('count for grenades, and a phone with the old page can still get kills without one', async () => {
    const thrown = Date.now() - 1600;
    await seedGame('live', { players: { ann: player('Ann', 0, { lastGrenadeAt: thrown }), bob: player('Bob', 1, { life: life({ hp: 10 }) }) } });
    await assertSucceeds(db('ann').ref(G).update({ ...grenadeHit('ann', 'bob', 's1', life({ hp: 10 }), thrown), 'kills/s1': kill('ann', 'bob') }));
    await seedGame('live', weak);
    await assertSucceeds(db('ann').ref(G).update(hitUpdate('ann', 'bob', 's2', life({ hp: 10 }))));
  });
});

describe('the clips page', () => {
  const fill = (over = {}) =>
    admin((d) =>
      d.ref('clips').set({
        open: true, admins: { boss: true }, public: { c1: card(1), c2: card(2) }, comments: { c1: { m1: { by: 'g1', name: 'Annie', text: 'hi', at: 1 } } },
        people: { g1: { name: 'Annie' } }, votes: { g1: { c1: true } }, starring: { bob: { c1: { name: 'Annie', at: 1 } } }, review: { c2: { why: 'me' } },
        private: { c1: { author: 'g1' } }, limits: { today: { g1: { posts: 1 } } }, ...over,
      }),
    );

  it('can be read by anyone, signed in or not, a page at a time', async () => {
    await fill();
    for (const who of [null, 'ann']) {
      const top = await db(who).ref('clips/public').orderByChild('rank').limitToLast(30).get();
      await assertSucceeds(db(who).ref('clips/public').orderByChild('day').limitToLast(3).get());
      expect(Object.keys(top.val())).toHaveLength(2);
      await assertSucceeds(db(who).ref('clips/public').orderByChild('at').limitToLast(10).get());
      await assertSucceeds(db(who).ref('clips/public/c1').get());
      await assertSucceeds(db(who).ref('clips/comments/c1').get());
      await assertSucceeds(db(who).ref('clips/open').get());
      await assertFails(db(who).ref('clips/public').get());
      await assertFails(db(who).ref('clips/public').limitToLast(31).get());
      await assertFails(db(who).ref('clips/comments').get());
      await assertFails(db(who).ref('clips').get());
    }
  });

  it('is gone while it is closed, except for the owner', async () => {
    for (const open of [false, null]) {
      await fill({ open });
      await assertFails(db('ann').ref('clips/public').limitToLast(5).get());
      await assertFails(db(null).ref('clips/public/c1').get());
      await assertFails(db('ann').ref('clips/comments/c1').get());
      await assertSucceeds(db('boss').ref('clips/public').limitToLast(5).get());
      await assertSucceeds(db('boss').ref('clips/public/c1').get());
    }
  });

  it('keeps what is yours to you, what is reported to the owner, and the rest to the server', async () => {
    await fill();
    for (const path of ['people/g1', 'votes/g1']) {
      await assertSucceeds(db('g1').ref(`clips/${path}`).get());
      for (const other of ['ann', 'boss', null]) await assertFails(db(other).ref(`clips/${path}`).get());
    }
    await assertSucceeds(db('bob').ref('clips/starring/bob').get());
    await assertFails(db('ann').ref('clips/starring/bob').get());
    await assertSucceeds(db('boss').ref('clips/review').get());
    await assertSucceeds(db('ann').ref('clips/admins/ann').get());
    for (const who of ['ann', 'g1', null]) for (const path of ['review', 'private/c1', 'limits', 'admins', 'admins/boss']) await assertFails(db(who).ref(`clips/${path}`).get());
    for (const path of ['private/c1', 'limits']) await assertFails(db('boss').ref(`clips/${path}`).get());
  });

  it("can't be written by any phone, not even the owner's", async () => {
    await fill();
    for (const who of ['ann', 'g1', 'boss']) {
      for (const [path, value] of [['open', false], ['public/c3', card(3)], ['public/c1/votes', 99], ['comments/c1/m2', { by: who, name: 'x', text: 'x', at: 1 }], [`people/${who}`, { name: 'x' }], [`votes/${who}/c1`, true], [`admins/${who}`, true], ['review/c2', null], ['private/c1', null], ['starring/bob/c1', null]] as const) {
        await assertFails(db(who).ref(`clips/${path}`).set(value));
      }
    }
  });

  it('lets you mark a clip of you as seen, and say no to clips of you', async () => {
    await fill();
    await assertSucceeds(db('bob').ref('clips/starring/bob/c1/seen').set(true));
    await assertFails(db('ann').ref('clips/starring/bob/c1/seen').set(true));
    await assertFails(db('bob').ref('clips/starring/bob/c1/seen').set('x'));
    await assertFails(db('bob').ref('clips/starring/bob/made-up/seen').set(true));
    await assertSucceeds(db('bob').ref('clips/optOut/bob').set(true));
    await assertSucceeds(db('ann').ref('clips/optOut/bob').get());
    await assertFails(db('ann').ref('clips/optOut/bob').remove());
    await assertFails(db('bob').ref('clips/optOut/bob').set(false));
    await assertSucceeds(db('bob').ref('clips/optOut/bob').remove());
  });
});
