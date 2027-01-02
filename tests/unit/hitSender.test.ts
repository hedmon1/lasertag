import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RULES_FOR, freshLife, type Life } from '../../src/game/rules.ts';
import { gun } from '../../src/game/guns.ts';

/** What was written, and how the database answers the next writes. */
const db = vi.hoisted(() => ({ writes: [] as Record<string, unknown>[], answer: () => Promise.resolve() as Promise<void>, life: null as unknown }));
vi.mock('firebase/database', () => ({
  get: async () => ({ exists: () => !!db.life, val: () => db.life }),
  push: () => ({ key: `s${db.writes.length}` }),
  ref: (_: unknown, path: string) => path,
  serverTimestamp: () => 0,
  update: (_: unknown, changes: Record<string, unknown>) => (db.writes.push(changes), db.answer()),
}));
vi.mock('../../src/net/firebase.ts', () => ({ database: () => ({}), serverNow: () => 1_000_000, currentUser: async () => ({ uid: 'ann' }) }));
const { hitSender } = await import('../../src/net/game.ts');

const R = RULES_FOR.match, smg = gun('stinger'), doc = { id: smg.id, damage: smg.damage, cooldownMs: 1 } as Parameters<ReturnType<typeof hitSender>['send']>[3];
const need = Math.ceil(R.hp / smg.damage), hit = { target: 'bob', distanceM: 5, head: false };

describe('sending hits', () => {
  beforeEach(() => Object.assign(db, { writes: [], answer: () => Promise.resolve(), life: null }));

  it('knows the last hit is on its way before the screen does', async () => {
    const hits = hitSender('ABCD', 'ann'), known = freshLife(R);
    const sent = [];
    for (let i = 0; i < need; i++) {
      expect(hits.finished(known)).toBe(false);
      sent.push(hits.send(hit, known, R, doc));
    }
    // None of them have shown on screen yet: `known` is still at full health.
    expect(hits.finished(known)).toBe(true);
    const results = await Promise.all(sent);
    expect(results.filter((r) => r.ok && r.kill)).toHaveLength(1);
    expect(hits.finished(known)).toBe(true);
    expect(db.writes).toHaveLength(need);
  });

  it('starts over when they respawn', async () => {
    const hits = hitSender('ABCD', 'ann'), known = freshLife(R);
    for (let i = 0; i < need; i++) await hits.send(hit, known, R, doc);
    const back: Life = { ...freshLife(R, need), spawnAt: 5 };
    expect(hits.finished(back)).toBe(false);
  });

  it("doesn't count hits the database refused", async () => {
    const hits = hitSender('ABCD', 'ann'), known = freshLife(R);
    db.answer = () => Promise.reject(new Error('refused'));
    db.life = known;
    for (let i = 0; i < need; i++) expect((await hits.send(hit, known, R, doc)).ok).toBe(false);
    expect(hits.finished(known)).toBe(false);
  });
});
