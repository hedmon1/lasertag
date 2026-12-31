// The normal game, in rounds: a kill ends the round. Then there's a break, for the replay of it
// and to get back into position. Both start the next one with full health, at the same moment: once
// the break is over, or sooner if both are done with it. scripts/build-rules.mjs writes the same
// into database.rules.json. Pure, unit tested.
import type { GameRules, Life } from './rules.ts';

export const ROUNDS = {
  /** Counted down before every round, after the break. */
  countMs: 3000,
  /** After the kill, before anything covers the camera: you see it land. The replay needs this second too. */
  landMs: 700,
  /** The replay of the kill that won the match, before the scoreboard. */
  finalMs: 10_500,
  /** What a game is set to. `respawnMs` is the break. Nobody is protected: both start at once. */
  rules: { killLimit: 5, respawnMs: 10_000, protectMs: 0, durationMs: 30 * 60 * 1000 },
};

export const isRounds = (rules: Pick<GameRules, 'mode'>) => rules.mode === 'rounds';

/** Who tapped Continue in this break, and when (server time). */
export type Onward = Record<string, number>;

/** When the next round starts (server time). `seated` are the two players. */
export function nextRoundAt(down: Pick<Life, 'diedAt'>, onward: Onward, seated: string[], rules: Pick<GameRules, 'respawnMs'>): number {
  const both = seated.length === 2 && seated.every((uid) => onward[uid]);
  const over = down.diedAt + rules.respawnMs;
  return Math.min(over, both ? Math.max(...seated.map((uid) => onward[uid])) : over) + ROUNDS.countMs;
}

/** Where a break is at the server time `now`. */
export function breakAt(diedAt: number, nextAt: number, now: number): { stage: 'land' | 'break' | 'count'; /** Whole seconds until the next round, or in the break, until its countdown. */ left: number } {
  if (now >= nextAt - ROUNDS.countMs) return { stage: 'count', left: Math.max(1, Math.ceil((nextAt - now) / 1000)) };
  return { stage: now < diedAt + ROUNDS.landMs ? 'land' : 'break', left: Math.max(0, Math.ceil((nextAt - ROUNDS.countMs - now) / 1000)) };
}
