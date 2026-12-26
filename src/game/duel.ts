// Quick Draw. Stand back to back, both tap Ready, and walk while the phones count ten steps. After
// a random wait a horn sounds and DRAW appears: turn and fire. One hit wins the round with any gun,
// and firing before DRAW loses it. The phones share the server's clock, so the horn sounds on both
// at once. scripts/build-rules.mjs writes these numbers into database.rules.json. Pure, unit tested.
import type { ShotRecord } from './score.ts';

export const DUEL = {
  /** Steps counted aloud, and how long each takes. */
  steps: 10,
  stepMs: 1000,
  /** From both being ready to the first step, so the news has reached both phones. */
  leadMs: 2000,
  /** From the last step to DRAW: a random time between these. */
  waitMs: { min: 1500, max: 6000 },
  /** Between two shots. */
  againMs: 1000,
  /** The same for every gun, so none of them is the one to pick. */
  hitWidth: 0.8,
  /** A false start can reach the server this long after DRAW. */
  foulGraceMs: 2000,
  /** What the game is set to when you pick Quick Draw. */
  rules: { killLimit: 3, respawnMs: 3000, durationMs: 20 * 60 * 1000 },
  /** From Start game to the first round. */
  startMs: 3000,
};

export interface DuelRound {
  /** 1, 2, 3 and so on. */
  n: number;
  /** Who has tapped Ready for it. */
  ready: string[];
  /** Server times of the first step and of DRAW. Null until both are ready. */
  startAt: number | null;
  drawAt: number | null;
  /** How it ended: the shot that hit, or who fired too early. */
  shot: string | null;
  foul: string | null;
}

/** Rounds as the database has them. It sends numbered lists as arrays, with holes. */
export function roundsOf(raw: unknown): DuelRound[] {
  type Raw = { ready?: Record<string, boolean>; startAt?: number; drawAt?: number; shot?: string; foul?: string };
  return Object.entries((raw ?? {}) as Record<string, Raw | null>)
    .flatMap(([n, r]) => (r ? [{ n: Number(n), ready: Object.keys(r.ready ?? {}), startAt: r.startAt ?? null, drawAt: r.drawAt ?? null, shot: r.shot ?? null, foul: r.foul ?? null }] : []))
    .sort((a, b) => a.n - b.n);
}

export const isDecided = (r: DuelRound) => !!r.shot || !!r.foul;

/** The round being played, or the one to get ready for. */
export function currentRound(rounds: DuelRound[]): DuelRound {
  return rounds.find((r) => !isDecided(r)) ?? { n: (rounds.at(-1)?.n ?? 0) + 1, ready: [], startAt: null, drawAt: null, shot: null, foul: null };
}

/** When a round starts and when it's DRAW, from the server's time now and a random number (0 to 1). */
export function timesFor(now: number, random: number): { startAt: number; drawAt: number } {
  const startAt = Math.round(now + DUEL.leadMs);
  const { min, max } = DUEL.waitMs;
  return { startAt, drawAt: startAt + DUEL.steps * DUEL.stepMs + Math.round(min + (max - min) * random) };
}

/** Where a round is at the server time `now`. `step` is 0 until the first one is counted. */
export function stageAt(r: Pick<DuelRound, 'startAt' | 'drawAt'>, now: number): { stage: 'ready' | 'walk' | 'wait' | 'draw'; step: number } {
  if (r.startAt === null || r.drawAt === null) return { stage: 'ready', step: 0 };
  const step = Math.max(0, Math.min(DUEL.steps, Math.floor((now - r.startAt) / DUEL.stepMs) + 1));
  if (now >= r.drawAt) return { stage: 'draw', step };
  return { stage: now >= r.startAt + DUEL.steps * DUEL.stepMs ? 'wait' : 'walk', step };
}

/** How a round ended. */
export interface RoundResult {
  n: number;
  winner: string;
  loser: string;
  /** The loser fired before DRAW. */
  foul: boolean;
  /** The winning shot, unless it was a foul. */
  shot: ShotRecord | null;
}

/** Every decided round, in order. One whose shot hasn't arrived yet is left out. */
export function resultsOf(rounds: DuelRound[], shots: ShotRecord[], players: Record<string, { slot: number }>): RoundResult[] {
  const seated = Object.keys(players).filter((uid) => players[uid].slot >= 0);
  return rounds.flatMap((r): RoundResult[] => {
    if (r.foul) {
      const winner = seated.find((uid) => uid !== r.foul);
      return winner ? [{ n: r.n, winner, loser: r.foul, foul: true, shot: null }] : [];
    }
    const shot = r.shot && shots.find((s) => s.id === r.shot);
    return shot ? [{ n: r.n, winner: shot.by, loser: shot.target, foul: false, shot }] : [];
  });
}

/** A reaction time: "0.41 s". */
export function drawTime(ms: number): string {
  return `${(Math.max(10, ms) / 1000).toFixed(2)} s`;
}
