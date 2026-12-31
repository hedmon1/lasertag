import { describe, expect, it } from 'vitest';
import { ROUNDS, breakAt, isRounds, nextRoundAt } from '../../src/game/rounds.ts';
import { DEFAULT_RULES, RULES_FOR, RULE_LIMITS } from '../../src/game/rules.ts';

const seated = ['ann', 'bob'], R = DEFAULT_RULES, down = { diedAt: 100_000 };
const BREAK = R.respawnMs, COUNT = ROUNDS.countMs;

describe('rounds', () => {
  it('is the normal game, with a 10 second break', () => {
    expect(isRounds(DEFAULT_RULES)).toBe(true);
    expect(isRounds(RULES_FOR.match)).toBe(false);
    // Games from before there were modes.
    expect(isRounds({})).toBe(false);
    expect(BREAK).toBe(10_000);
  });

  it('starts every kind of game with settings the database accepts', () => {
    for (const rules of Object.values(RULES_FOR)) {
      for (const [k, { min, max }] of Object.entries(RULE_LIMITS)) {
        expect(rules[k as keyof typeof RULE_LIMITS]).toBeGreaterThanOrEqual(min);
        expect(rules[k as keyof typeof RULE_LIMITS]).toBeLessThanOrEqual(max);
      }
    }
  });

  it('waits for the whole break, unless both are done with it', () => {
    const full = 100_000 + BREAK + COUNT;
    expect(nextRoundAt(down, {}, seated, R)).toBe(full);
    expect(nextRoundAt(down, { ann: 103_000 }, seated, R)).toBe(full);
    expect(nextRoundAt(down, { ann: 103_000, bob: 104_500 }, seated, R)).toBe(104_500 + COUNT);
    // The last one at the very end of the break changes nothing.
    expect(nextRoundAt(down, { ann: 103_000, bob: 100_000 + BREAK + 900 }, seated, R)).toBe(full);
    // Someone left: their Continue can't come.
    expect(nextRoundAt(down, { ann: 103_000 }, ['ann'], R)).toBe(full);
  });

  it('shows the kill land, then the break, then counts down', () => {
    const next = nextRoundAt(down, {}, seated, R), at = (ms: number) => breakAt(100_000, next, 100_000 + ms);
    expect(at(0)).toEqual({ stage: 'land', left: 10 });
    expect(at(ROUNDS.landMs)).toEqual({ stage: 'break', left: 10 });
    expect(at(5500)).toEqual({ stage: 'break', left: 5 });
    expect(at(BREAK - 1)).toEqual({ stage: 'break', left: 1 });
    expect(at(BREAK)).toEqual({ stage: 'count', left: 3 });
    expect(at(BREAK + 2500)).toEqual({ stage: 'count', left: 1 });
    // The news of the new round takes a moment.
    expect(at(BREAK + COUNT + 300)).toEqual({ stage: 'count', left: 1 });
  });
});
