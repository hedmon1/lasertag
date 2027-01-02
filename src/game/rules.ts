// Game rules and the life state machine. The database rules (database.rules.json) enforce
// exactly the same transitions server-side; tests/rules checks the two agree. Damage and the
// time between hits belong to each player's gun (guns.ts).

import { DUEL } from './duel.ts';
import { ROUNDS } from './rounds.ts';

/**
 * 'match' is the normal game: whoever is hit comes back while it goes on, and the replays wait for
 * the scoreboard. In 'rounds' a kill ends the round, then there's a break with its replay
 * (rounds.ts). 'duel' is Quick Draw (duel.ts). Games from before there were modes have none, and
 * are a match.
 */
export type GameMode = 'match' | 'rounds' | 'duel';

export interface GameRules {
  mode?: GameMode;
  hp: number;
  /** Until you're back. With rounds, the break after a kill. */
  respawnMs: number;
  protectMs: number;
  durationMs: number;
  /** Kills to win, or rounds. */
  killLimit: number;
}

/** What each kind of game starts from. */
export const RULES_FOR: Record<GameMode, GameRules> = {
  match: { mode: 'match', hp: 100, respawnMs: 3000, protectMs: 2000, durationMs: 10 * 60 * 1000, killLimit: 10 },
  rounds: { mode: 'rounds', hp: 100, ...ROUNDS.rules },
  duel: { mode: 'duel', hp: 100, protectMs: 2000, ...DUEL.rules },
};
export const DEFAULT_RULES = RULES_FOR.match;

export const isDuel = (rules: GameRules) => rules.mode === 'duel';

/** Host-adjustable ranges, mirrored in database.rules.json. */
export const RULE_LIMITS = {
  respawnMs: { min: 3000, max: 30000 },
  durationMs: { min: 60 * 1000, max: 60 * 60 * 1000 },
  killLimit: { min: 1, max: 50 },
};

export interface Life {
  hp: number;
  alive: boolean;
  /** Bumped on every change, so two shooters can't both apply a hit to the same state. */
  seq: number;
  /** Id of the shot that last changed this life, or ''. */
  shot: string;
  /** Server time of death, 0 while alive. */
  diedAt: number;
  /** Server time of the last respawn, 0 at game start. */
  spawnAt: number;
}

export function freshLife(rules: GameRules, prevSeq?: number): Life {
  return { hp: rules.hp, alive: true, seq: prevSeq === undefined ? 0 : prevSeq + 1, shot: '', diedAt: 0, spawnAt: 0 };
}

/** What one shot takes: the gun's damage, doubled for a headshot. */
export function shotDamage(gun: { damage: number }, head: boolean): number {
  return head ? gun.damage * 2 : gun.damage;
}

/** The life after one hit for `damage`. `diedAt` is the caller's timestamp (the database uses its own clock). */
export function lifeAfterHit(life: Life, damage: number, shotId: string, diedAt: number): Life {
  const kill = life.hp <= damage;
  return {
    hp: kill ? 0 : life.hp - damage,
    alive: !kill,
    seq: life.seq + 1,
    shot: shotId,
    diedAt: kill ? diedAt : 0,
    spawnAt: life.spawnAt,
  };
}

export function respawnAt(life: Life, rules: GameRules): number {
  return life.diedAt + rules.respawnMs;
}

export function canRespawn(life: Life, rules: GameRules, now: number): boolean {
  return !life.alive && now >= respawnAt(life, rules);
}

export function isProtected(life: Life, rules: GameRules, now: number): boolean {
  return life.alive && life.spawnAt > 0 && now < life.spawnAt + rules.protectMs;
}
