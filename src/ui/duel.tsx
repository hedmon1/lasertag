// Quick Draw on screen: the count, the horn, and what covers the camera between rounds. The rules
// of it are in game/duel.ts. Both phones work out the same moments from the server's clock.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Menu } from 'lucide-react';
import { falseStart, setReady, startRound, syncClock } from '../net/game.ts';
import { serverNow } from '../net/firebase.ts';
import type { GameView } from '../net/useGame.ts';
import { DUEL, currentRound, drawTime, resultsOf, stageAt, type DuelRound, type RoundResult } from '../game/duel.ts';
import { HP, type Gun } from '../game/guns.ts';
import { isDuel } from '../game/rules.ts';
import { buzz, sfx, unlockAudio } from './sound.ts';

/** Any gun in a duel: one shot per pull, then a short wait, and it never runs out. */
export function duelGun(g: Gun): Gun {
  return { ...g, mode: 'semi', fireMs: DUEL.againMs, magazine: 999, rangeM: null, hitWidth: DUEL.hitWidth, damage: HP };
}

type Stage = ReturnType<typeof stageAt>['stage'];

export interface Duel {
  /** False in a match: then nothing here matters. */
  on: boolean;
  round: DuelRound;
  results: RoundResult[];
  /** Someone has won it. */
  over: boolean;
  stage: Stage;
  step: number;
  /** Your gun is up: from DRAW, and if you won with it, until the next round. */
  gunUp: boolean;
  /** The trigger was pulled: true if the gun may fire. Before DRAW it's a false start. */
  pull: () => boolean;
  /** The round, and when it was DRAW on this phone (performance.now()). Null before that. */
  drawn: () => { round: number; at: number } | null;
}

export function useDuel(code: string, g: GameView, opponentId: string | null): Duel {
  const uid = g.uid!, meta = g.meta!;
  const on = isDuel(meta.rules);
  const round = currentRound(g.rounds);
  const results = on ? resultsOf(g.rounds, g.shots, g.players) : [];
  const wins = (id: string | null) => results.filter((r) => r.winner === id).length;
  const over = on && Math.max(wins(uid), wins(opponentId)) >= meta.rules.killLimit;

  // The count and the horn run on their own timers: the screen's ticks are too far apart.
  const { n, startAt, drawAt } = round;
  const [shown, setShown] = useState<{ n: number; stage: Stage; step: number }>({ n: 0, stage: 'ready', step: 0 });
  const now = useRef<{ n: number; stage: Stage; drawnAt: number }>({ n: 0, stage: 'ready', drawnAt: 0 });
  useEffect(() => {
    if (!on || startAt === null || drawAt === null) return;
    const go = (stage: Stage, step: number, late = 0) => {
      now.current = { n, stage, drawnAt: stage === 'draw' ? performance.now() - late : 0 };
      setShown({ n, stage, step });
    };
    const t = serverNow(), first = stageAt({ startAt, drawAt }, t);
    go(first.stage, first.step, t - drawAt);
    const timers: number[] = [];
    const at = (when: number, fn: () => void) => when > t && timers.push(window.setTimeout(fn, when - t));
    for (let i = 1; i <= DUEL.steps; i++) {
      at(startAt + (i - 1) * DUEL.stepMs, () => {
        go('walk', i);
        sfx.countdown();
      });
    }
    at(startAt + DUEL.steps * DUEL.stepMs, () => go('wait', DUEL.steps));
    at(drawAt, () => {
      go('draw', DUEL.steps);
      sfx.horn();
      buzz([120, 40, 120]);
    });
    return () => timers.forEach(clearTimeout);
  }, [on, n, startAt, drawAt]);

  // Before each round, while there's time.
  useEffect(() => {
    if (on && !over) syncClock(code, uid).catch(() => {});
  }, [on, over, code, uid, n]);

  // The host's phone starts the round once both are ready and back up.
  const starting = useRef(false);
  const ids = Object.keys(g.players).filter((id) => g.players[id].slot >= 0);
  const set = on && !over && startAt === null && ids.length === 2 && ids.every((id) => round.ready.includes(id) && g.players[id].life.alive);
  useEffect(() => {
    if (!set || meta.host !== uid || starting.current || serverNow() < (meta.startAt ?? 0)) return;
    starting.current = true;
    startRound(code, n)
      .catch(() => {})
      .finally(() => setTimeout(() => (starting.current = false), 500));
  });

  // Someone fired too early. Your own was heard when you did it.
  const last = results.at(-1);
  const heard = useRef(last?.n ?? 0);
  useEffect(() => {
    if (!last || last.n <= heard.current) return;
    heard.current = last.n;
    if (last.foul && last.loser !== uid) sfx.foul();
  }, [last?.n]);

  const fouled = useRef(0);
  const live = shown.n === n && startAt !== null;
  const stage = live ? shown.stage : 'ready';
  return {
    on, round, results, over,
    stage,
    step: live ? shown.step : 0,
    gunUp: stage === 'draw' || (stage === 'ready' && last?.winner === uid && !last.foul),
    pull() {
      if (now.current.n !== n || startAt === null) return false;
      if (now.current.stage === 'wait' && fouled.current !== n) {
        fouled.current = n;
        sfx.foul();
        buzz([60, 40, 60, 40, 200]);
        falseStart(code, uid, n).catch(() => {});
      }
      return now.current.stage === 'draw';
    },
    drawn: () => (now.current.n === n && now.current.stage === 'draw' ? { round: n, at: now.current.drawnAt } : null),
  };
}

/** WAIT until the horn, then DRAW for a moment. */
export function DuelCall({ duel }: { duel: Duel }) {
  if (duel.stage !== 'wait' && duel.stage !== 'draw') return null;
  return <div key={duel.stage} className={`duel-call ${duel.stage}`} role="status">{duel.stage === 'wait' ? 'Wait' : 'Draw'}</div>;
}

/** Over the camera between rounds, and during the walk. */
export function DuelCover({ duel, g, opponentId, photo, canPlay, wait, onMenu, code }: {
  duel: Duel;
  g: GameView;
  opponentId: string | null;
  /** The shot that got you, once it's here. */
  photo: string | null;
  /** The camera and the AI are running. Until then, `wait` says what is missing. */
  canPlay: boolean;
  wait: ReactNode;
  onMenu: () => void;
  code: string;
}) {
  const uid = g.uid!, { round, stage, step } = duel;
  if (stage === 'wait' || stage === 'draw') return null;
  const them = (opponentId && g.players[opponentId]?.name) || 'the other player';
  const last = duel.results.at(-1);
  const won = last?.winner === uid;
  const ready = round.ready.includes(uid);
  const menu = <button className="hud-chip duel-menu" onClick={onMenu} aria-label="Menu"><Menu /></button>;

  if (stage === 'walk') {
    return (
      <div className="cover duel" data-testid="duel-walk">
        {menu}
        <div className="kicker">Round {round.n}</div>
        <div className="big num">{step}</div>
        <div className="title">Walk on the count</div>
        <div className="muted">After {DUEL.steps}, stop and wait for DRAW. Then turn and fire.</div>
      </div>
    );
  }

  const shot = last?.shot;
  return (
    <div className={`cover duel${last && !won ? ' down' : ''}${last && won && !last.foul ? ' late' : ''}${photo && shot && !won ? ' with-photo' : ''}`} data-testid="duel-ready">
      {menu}
      {photo && shot && !won && <img className="killcam" src={photo} alt="The shot that got you" />}
      <div className="duel-words">
        {last ? (
          <>
            <div className="title">{won ? 'You win' : `${them} wins`} round {last.n}</div>
            <div className="duel-how">
              {last.foul
                ? won ? `${them} fired before DRAW` : 'You fired before DRAW'
                : <>{shot!.draw !== undefined && <b className="num">{drawTime(shot!.draw)}</b>} after DRAW{shot!.dist > 0 ? `, ${Math.max(1, Math.round(shot!.dist))}\u00a0m` : ''}</>}
            </div>
            <DuelScore duel={duel} uid={uid} opponentId={opponentId} them={them} />
          </>
        ) : (
          <div className="title">Quick Draw</div>
        )}
        {duel.over ? null : (
          <>
            <div className="muted">Stand back to back in a clear space, then both tap Ready.</div>
            <button
              className="btn btn-primary"
              disabled={ready || !canPlay}
              onClick={() => {
                unlockAudio();
                setReady(code, uid, round.n).catch(() => {});
              }}
            >
              {canPlay && <Check />}
              {!canPlay ? wait : ready ? `Waiting for ${them}` : 'Ready'}
            </button>
            {!ready && opponentId && round.ready.includes(opponentId) && <div className="kicker">{them} is ready</div>}
          </>
        )}
      </div>
    </div>
  );
}

/** Both scores: rounds won. */
function DuelScore({ duel, uid, opponentId, them }: { duel: Duel; uid: string; opponentId: string | null; them: string }) {
  const wins = (id: string | null) => duel.results.filter((r) => r.winner === id).length;
  return (
    <div className="duel-score" data-testid="duel-score">
      <span>You <b className="num mine">{wins(uid)}</b></span>
      <span><i>{them}</i> <b className="num theirs">{wins(opponentId)}</b></span>
    </div>
  );
}
