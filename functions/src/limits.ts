// How often one person can do something in a day (UTC). Kept in the database for two days.
import { createHash } from 'node:crypto';
import { getDatabase } from 'firebase-admin/database';
import { Refused } from './refused.ts';

const DAY = 24 * 3600_000;
const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

let tidied = '';
/** The first call of the day clears out the days before yesterday. */
async function tidy() {
  const day = today();
  if (tidied === day) return;
  tidied = day;
  const old = await getDatabase().ref('clips/limits').orderByKey().endAt(today(Date.now() - 2 * DAY)).get();
  if (old.exists()) await old.ref.update(Object.fromEntries(Object.keys(old.val()).map((k) => [k, null])));
}

/** Counts one, or refuses if that would be more than `max` today. Returns how to take it back. */
export async function spend(who: string, what: string, max: number, refusal: string): Promise<() => Promise<void>> {
  const ref = getDatabase().ref(`clips/limits/${today()}/${who}/${what}`);
  const { committed } = await ref.transaction((n: number | null) => ((n ?? 0) >= max ? undefined : (n ?? 0) + 1));
  if (!committed) throw new Refused('resource-exhausted', refusal);
  await tidy().catch(() => {});
  return async () => {
    await ref.transaction((n: number | null) => Math.max(0, (n ?? 1) - 1));
  };
}

/**
 * Who is calling, without keeping their address: it's scrambled with the day, and goes with it.
 * Google adds the real address at the end of the list. What's before it can be made up.
 */
export function addressKey(forwarded: string | string[] | undefined): string {
  const address = String(forwarded ?? '').split(',').at(-1)!.trim() || 'unknown';
  return `ip-${createHash('sha256').update(`${today()} ${address}`).digest('hex').slice(0, 24)}`;
}
