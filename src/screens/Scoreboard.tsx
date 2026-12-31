import { useMemo, useState } from 'react';
import { ChartColumn, LogOut, RotateCcw } from 'lucide-react';
import type { GameView } from '../net/useGame.ts';
import { playAgain } from '../net/game.ts';
import { drawTime, resultsOf } from '../game/duel.ts';
import { isDuel } from '../game/rules.ts';
import { isRounds } from '../game/rounds.ts';
import { finalKill, highlights, isTie, noHighlights, scoreboard, type Leader } from '../game/score.ts';
import { gun as gunById } from '../game/guns.ts';
import { roundKey } from '../replay/kill.ts';
import { go } from '../ui/router.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { ClipCard } from '../ui/Clips.tsx';
import { StarringNotice } from '../ui/Starring.tsx';

export function Scoreboard({ code, g }: { code: string; g: GameView }) {
  const meta = g.meta!;
  const duel = useMemo(() => (isDuel(meta.rules) ? resultsOf(g.rounds, g.shots, g.players) : undefined), [meta.rules, g.rounds, g.shots, g.players]);
  const rows = useMemo(() => scoreboard(g.players, g.shots, duel), [g.players, g.shots, duel]);
  const best = useMemo(() => highlights(g.players, g.shots), [g.players, g.shots]);
  const round = roundKey(code, meta.startAt);
  const won = useMemo(() => finalKill(rows, g.shots, duel), [rows, g.shots, duel]);
  const names = (uids: string[]) => uids.map((u) => g.players[u]?.name ?? 'Someone').join(' and ');
  const lead = (l: Leader, unit: string) => `${names(l.uids)}${l.uids.length > 1 ? ', ' : ' · '}${l.count} ${unit}${l.uids.length > 1 ? ' each' : ''}`;
  const isHost = meta.host === g.uid;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState(false);
  const top = rows[0];
  const unit = duel || isRounds(meta.rules) ? ['round', 'rounds'] : ['kill', 'kills'];

  const awards = noHighlights(best) ? null : (
    <dl className="highlights">
      {best.fastest && (
        <div>
          <dt>Fastest draw</dt>
          <dd>{names([best.fastest.by])} · {drawTime(best.fastest.ms)}</dd>
        </div>
      )}
      {best.longest && (
        <div>
          <dt>Longest hit</dt>
          <dd>{names([best.longest.by])} · {best.longest.dist.toFixed(1)} m{best.longest.gun ? <small>{gunById(best.longest.gun).name}</small> : null}</dd>
        </div>
      )}
      {best.heads && (
        <div>
          <dt>Most headshots</dt>
          <dd>{lead(best.heads, best.heads.count === 1 ? 'headshot' : 'headshots')}</dd>
        </div>
      )}
      {best.streak && !duel && (
        <div>
          <dt>Best streak</dt>
          <dd>{lead(best.streak, 'kills in a row')}</dd>
        </div>
      )}
      {best.grenadeKills && (
        <div>
          <dt>Grenade kills</dt>
          <dd>{lead(best.grenadeKills, best.grenadeKills.count === 1 ? 'kill' : 'kills')}</dd>
        </div>
      )}
    </dl>
  );

  return (
    <main className="page fit results" data-testid="scoreboard">
      <div className="col">
        <div className="bar">
          <div className="brand">Game {code}</div>
          <button className="btn btn-quiet btn-small" onClick={() => go('')}><LogOut />Leave</button>
        </div>
        <h1>{top && top.points > 0 && !isTie(rows) ? `${top.name} wins` : 'Results'}</h1>
        <div className="final" data-testid="final">
          {rows.map((r) => (
            <div key={r.uid} className={`final-side seat-${r.slot}`}>
              <span className="final-name">{r.name}</span>
              <b className="num">{r.points}</b>
              <span className="final-unit">{unit[r.points === 1 ? 0 : 1]}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="col">
        <ClipCard
          round={round}
          finalId={won?.by === g.uid ? won!.id : null}
          fallback={awards}
        />

        {error && <div className="error">{error}</div>}

        <div className="dock">
          {!isHost && <p className="note grow">The host can start another round.</p>}
          <button className="btn" onClick={() => setStats(true)}><ChartColumn />Stats</button>
          {isHost && (
            <button
              className="btn btn-primary grow"
              disabled={busy || meta.state !== 'ended'}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await playAgain(code, g.players, meta.rules);
                } catch (e) {
                  setError((e as Error).message);
                  setBusy(false);
                }
              }}
            >
              <RotateCcw />
              {meta.state !== 'ended' ? 'Closing…' : busy ? 'Resetting…' : 'Play again'}
            </button>
          )}
        </div>
      </div>

      <StarringNotice />
      {stats && (
        <Sheet title="Stats" tone="cyan" icon={<ChartColumn />} onClose={() => setStats(false)}>
          <table className={`score${duel ? ' duel' : ''}`}>
            <thead>
              <tr>
                <th>Player</th>
                {duel ? (
                  <>
                    <th>Won</th>
                    <th title="Fired before DRAW">Early</th>
                    <th title="Fastest draw">Best</th>
                  </>
                ) : (
                  <>
                    <th title="Kills">K</th>
                    <th title="Deaths">D</th>
                    <th title="Hits">Hits</th>
                    <th title="Accuracy">Acc</th>
                    <th title="Headshots">Head</th>
                    <th title="Grenade hits">Nade</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.uid} className={r.uid === g.uid ? 'me' : ''}>
                  <td>
                    <span className={`slot-badge mini on seat-${r.slot}`}>{r.slot + 1}P</span>
                    {r.name}
                  </td>
                  {duel ? (
                    <>
                      <td>{r.points}</td>
                      <td>{r.fouls}</td>
                      <td>{r.best === null ? '-' : drawTime(r.best)}</td>
                    </>
                  ) : (
                    <>
                      <td>{r.kills}</td>
                      <td>{r.deaths}</td>
                      <td>{r.hits}</td>
                      <td>{r.fired ? `${Math.round(r.accuracy * 100)}%` : '-'}</td>
                      <td>{r.heads}</td>
                      <td>{r.nades}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {awards}
        </Sheet>
      )}
    </main>
  );
}
