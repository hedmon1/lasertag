// The break after a kill (game/rounds.ts), on screen. Whoever got the kill sees the replay of it at
// once and can save it. The other sees the photo. Continue ends the break early if both tap it,
// then both phones count down to the next round.
import { useEffect, useRef, useState } from 'react';
import { Bookmark, BookmarkCheck, Menu } from 'lucide-react';
import { serverNow } from '../net/firebase.ts';
import { setOnward, startNextRound } from '../net/game.ts';
import type { GameView } from '../net/useGame.ts';
import type { Life } from '../game/rules.ts';
import { ROUNDS, breakAt, isRounds, nextRoundAt } from '../game/rounds.ts';
import type { ShotRecord } from '../game/score.ts';
import { clips, type Clip } from '../replay/clips.ts';
import { Versus } from './hud.tsx';
import { Killcam } from './Killcam.tsx';
import { sfx, unlockAudio } from './sound.ts';

export interface Rounds {
  /** False in a match and Quick Draw: then nothing here matters. */
  on: boolean;
  /** The round being played, or the one that just ended. */
  n: number;
  /** 'play' until someone goes down. */
  stage: 'play' | ReturnType<typeof breakAt>['stage'];
  /** Whole seconds until the countdown, and then until the next round. */
  left: number;
  /** The shot that ended it, by its id and once it's here. */
  shotId: string;
  shot: ShotRecord | undefined;
  /** You got them. */
  won: boolean;
  /** It won the match. */
  over: boolean;
  /** Who is done with the break. */
  onward: string[];
  goOn: () => void;
}

export function useRounds(code: string, g: GameView, over: boolean): Rounds {
  const uid = g.uid!, { rules } = g.meta!;
  const on = isRounds(rules);
  const seated = Object.keys(g.players).filter((id) => g.players[id].slot >= 0);
  const downId = on ? seated.find((id) => !g.players[id].life.alive) : undefined;
  const down: Life | null = downId ? g.players[downId].life : null;
  const shotId = down?.shot ?? '';
  const said = g.onward[shotId] ?? {};
  const nextAt = down ? nextRoundAt(down, said, seated, rules) : 0;
  const waiting = !!down && !over;

  // Everything happens on the server's clock, so it's at the same moment on both phones. The
  // screen's own ticks are too far apart for that.
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!down) return;
    const timers: number[] = [], t = serverNow();
    const at = (when: number, fn: () => void) => when > t && timers.push(window.setTimeout(() => (redraw((x) => x + 1), fn()), when - t));
    at(down.diedAt + ROUNDS.landMs, () => {});
    if (waiting) for (let s = ROUNDS.countMs; s > 0; s -= 1000) at(nextAt - s, () => sfx.countdown());
    return () => timers.forEach(clearTimeout);
  }, [shotId, nextAt, waiting]);

  const latest = useRef(g);
  latest.current = g;
  useEffect(() => {
    if (!waiting) return;
    let timer = 0;
    const start = () => {
      startNextRound(code, latest.current.players, latest.current.meta!.rules).catch(() => {});
      timer = window.setTimeout(start, 500);
    };
    timer = window.setTimeout(start, Math.max(0, nextAt - serverNow() + 40));
    return () => clearTimeout(timer);
  }, [code, shotId, nextAt, waiting]);

  // Back up: that's the start of the round.
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !down && on) sfx.go();
    was.current = !!down;
  }, [!!down, on]);

  const now = down ? breakAt(down.diedAt, over ? Infinity : nextAt, serverNow()) : null;
  return {
    on,
    n: g.shots.filter((s) => s.kill && s.id !== shotId).length + 1,
    stage: now?.stage ?? 'play',
    left: now && Number.isFinite(now.left) ? now.left : 0,
    shotId,
    shot: shotId ? g.shots.find((s) => s.id === shotId) : undefined,
    won: !!down && downId !== uid,
    over,
    onward: Object.keys(said),
    goOn() {
      unlockAudio();
      if (shotId && !said[uid]) setOnward(code, uid, shotId).catch(() => {});
    },
  };
}

/** Continue, with the seconds left on it. After the last kill of the match, it goes to the scoreboard. */
export function OnButton({ rounds, uid, them, onScoreboard }: { rounds: Rounds; uid: string; them: string; onScoreboard: () => void }) {
  if (rounds.over) return <button className="btn btn-primary" onClick={onScoreboard}>Scoreboard</button>;
  const said = rounds.onward.includes(uid);
  return (
    <button className="btn btn-primary" disabled={said} onClick={rounds.goOn}>
      <span className="break-on">{said ? `Waiting for ${them}` : 'Continue'}</span>
      <b className="num">{rounds.left}</b>
    </button>
  );
}

export function SaveButton({ clip }: { clip: Clip | undefined }) {
  const [error, setError] = useState(false);
  const saved = !!clip?.saved, label = saved ? 'Saved' : error ? "Didn't save" : 'Save';
  return (
    <button
      className={`btn${saved ? '' : ' btn-post'}`}
      disabled={!clip || saved}
      aria-label={label}
      onClick={() => {
        setError(false);
        clips.save(clip!.kill.id).catch(() => setError(true));
      }}
    >
      {saved ? <BookmarkCheck /> : <Bookmark />}
      <span>{label}</span>
    </button>
  );
}

/** What the one who got the kill sees. Until the replay is there, that's still the camera. */
export function WonBreak({ rounds, clip, uid, them, score, onMenu, onScoreboard }: {
  rounds: Rounds;
  clip: Clip | undefined;
  uid: string;
  them: string;
  score: [mine: number, theirs: number];
  onMenu: () => void;
  onScoreboard: () => void;
}) {
  return (
    <div className={`break${clip ? ' playing' : ''}`} data-testid="round-won">
      {/* No FINAL KILL on it: the words are already up there. */}
      {clip && <Killcam key={clip.kill.id} clip={clip} final={false} sound />}
      <button className="hud-chip duel-menu" onClick={onMenu} aria-label="Menu"><Menu /></button>
      <div className="break-top">
        <div className="title">{rounds.over ? 'You win' : `You win round ${rounds.n}`}</div>
        <Versus mine={score[0]} theirs={score[1]} them={them} />
      </div>
      <div className="break-acts">
        {!rounds.over && rounds.onward.some((id) => id !== uid) && <div className="kicker">{them} is ready</div>}
        <div className="row">
          <SaveButton clip={clip} />
          <OnButton rounds={rounds} uid={uid} them={them} onScoreboard={onScoreboard} />
        </div>
      </div>
    </div>
  );
}
