import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Check, Eye, LogOut, Pencil, Play, QrCode, Share2, SlidersHorizontal, Swords } from 'lucide-react';
import type { GameView } from '../net/useGame.ts';
import { SEATS, renamePlayer, setGun, setMode, setRules, startGame } from '../net/game.ts';
import { DUEL } from '../game/duel.ts';
import { isDuel, type GameMode, type GameRules } from '../game/rules.ts';
import { setOptOut, useClipsOpen, useOptOut } from '../clips/server.ts';
import { peopleAI } from '../detect/people.ts';
import { clips } from '../replay/clips.ts';
import { gameLink, go } from '../ui/router.ts';
import { save } from '../ui/storage.ts';
import { GunTile } from '../ui/GunTile.tsx';
import { LinkButton } from '../ui/LinkButton.tsx';
import { Qr } from '../ui/Qr.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { StarringNotice } from '../ui/Starring.tsx';
import { savedGun } from '../ui/loadout.ts';
import { gun as gunById } from '../game/guns.ts';

const LENGTHS = [5, 10, 15, 20];
const KILL_LIMITS = [5, 10, 15, 20];
const RESPAWNS = [5, 8, 12];
const DUEL_ROUNDS = [1, 2, 3, 5];
const ROUNDS_TO_WIN = [3, 5, 7, 10];
/** Long enough for the whole replay. Continue ends it sooner. */
const BREAKS = [10, 15, 20];
const MODES: [GameMode, string][] = [['rounds', 'Match'], ['match', 'Nonstop'], ['duel', 'Quick Draw']];

/** The game in two lines, on the button that changes it. */
function summary({ mode, killLimit, respawnMs, durationMs }: GameRules): [string, string] {
  if (mode === 'duel') return ['Quick Draw', `First to ${killLimit}, one hit wins`];
  if (mode === 'rounds') return [`First to ${killLimit} rounds`, `One kill a round, ${respawnMs / 1000} s break`];
  return [`${durationMs / 60000} min nonstop`, `${killLimit} kills to win, ${respawnMs / 1000} s respawn`];
}

export function Lobby({ code, g }: { code: string; g: GameView }) {
  const uid = g.uid!;
  const meta = g.meta!;
  const me = g.players[uid];
  const isHost = meta.host === uid;
  const duel = isDuel(meta.rules);
  const played: GameMode = meta.rules.mode ?? 'match', [title, detail] = summary(meta.rules);
  const change = isHost ? 'Change game' : 'Settings';
  const [error, setError] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(me?.name ?? '');
  const [starting, setStarting] = useState(false);
  const [settings, setSettings] = useState(false);
  const [scan, setScan] = useState(false);
  const clipsOpen = useClipsOpen(), optedOut = useOptOut(uid);

  // Start loading the person detector now so it is ready when the game starts, then the 3D gun
  // and what makes the clips.
  useEffect(() => {
    peopleAI.load().then(() => {
      import('../ui/viewmodel/viewmodel.ts').catch(() => {});
      clips.prepare();
    });
  }, []);

  // Back from the Armory with a different gun: put it on your player for the next round.
  const myGun = gunById(me?.gun?.id);
  useEffect(() => {
    const want = savedGun();
    if (me && me.gun?.id !== want) setGun(code, uid, want).catch(() => {});
  }, [code, uid, me?.gun?.id]);

  const seats = useMemo(() => {
    const bySeat = Array.from({ length: SEATS }, () => null as null | [string, (typeof g.players)[string]]);
    for (const entry of Object.entries(g.players)) if (entry[1].slot >= 0 && entry[1].slot < SEATS) bySeat[entry[1].slot] = entry;
    return bySeat;
  }, [g.players]);
  const full = seats.every(Boolean);

  return (
    <main className="page fit lobby">
      <div className="col">
        <div className="bar">
          <div className="brand">Lobby</div>
          <button className="btn btn-quiet btn-small" onClick={() => go('')}><LogOut />Leave</button>
        </div>

        <div className="code-row">
          <div className="code-display" aria-label={`Game code ${code}`}>{code}</div>
          <LinkButton className="btn-cyan" url={gameLink(code)} text={`Join my game: ${code}`} icon={<Share2 />}>Share</LinkButton>
        </div>

        <div className="list">
          {seats.map((entry, seat) => (
            <div className="list-item" key={seat}>
              <div className={`slot-badge seat-${seat}${entry ? ' on' : ''}`}>{seat + 1}P</div>
              {entry && entry[0] === uid && editingName ? (
                <form
                  className="row grow"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (nameDraft.trim()) renamePlayer(code, uid, nameDraft).catch(() => {});
                    save('name', nameDraft.trim());
                    setEditingName(false);
                  }}
                >
                  <input className="input grow" aria-label="Your name" autoFocus maxLength={16} value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} />
                  <button className="btn btn-small"><Check />Save</button>
                </form>
              ) : entry ? (
                <>
                  <div className="grow">
                    <div className="player-name">{entry[1].name}</div>
                    <div className="tags">
                      {entry[0] === meta.host && <span className="tag">Host</span>}
                      {entry[0] === uid && <span className="tag you">You</span>}
                      <span className="tag gun-tag" style={{ '--accent': gunById(entry[1].gun?.id).color } as CSSProperties}>
                        <Swords aria-hidden />
                        {gunById(entry[1].gun?.id).name}
                      </span>
                    </div>
                  </div>
                  {entry[0] === uid && (
                    <button className="icon-btn" aria-label="Rename" title="Rename" onClick={() => { setNameDraft(entry[1].name); setEditingName(true); }}><Pencil /></button>
                  )}
                  <span className={`dot${entry[1].online !== false ? ' on' : ''}`} title={entry[1].online !== false ? 'Online' : 'Offline'} />
                </>
              ) : (
                <>
                  <div className="grow muted">Waiting for player 2</div>
                  <button className="btn btn-small" onClick={() => setScan(true)}><QrCode />QR code</button>
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="col">
        <GunTile gun={myGun} action="Change gun" href={`#/armory?back=g/${code}`} />
        <button className="tile" aria-label={change} onClick={() => setSettings(true)}>
          <span className="tile-text">
            <span className="tile-name">{title}</span>
            <span className="muted">{detail}</span>
          </span>
          <span className="tile-action">{change}</span>
        </button>
        <p className="hint"><Eye aria-hidden />{duel ? 'Clear space, only you two in view.' : 'Play where only you two are in view.'}</p>

        {error && <div className="error">{error}</div>}

        <div className="dock">
          {!isHost ? (
            <p className="note grow">Waiting for the host to start.</p>
          ) : (
            <button
              className="btn btn-primary btn-block"
              disabled={!full || starting}
              onClick={async () => {
                setStarting(true);
                setError(null);
                try {
                  await startGame(code, meta.rules);
                } catch (e) {
                  setError(`Could not start: ${(e as Error).message}`);
                  setStarting(false);
                }
              }}
            >
              <Play />
              {starting ? 'Starting…' : 'Start game'}
            </button>
          )}
        </div>
      </div>

      {/* Gone by itself once they're in. */}
      {scan && !full && (
        <Sheet title="QR code" tone="cyan" icon={<QrCode />} onClose={() => setScan(false)}>
          <div className="scan">
            <Qr text={gameLink(code)} label={`QR code to join game ${code}`} />
            <p>Scan it with the other phone's camera to join.</p>
            <div className="code-display" aria-hidden>{code}</div>
          </div>
        </Sheet>
      )}

      <StarringNotice />
      {settings && (
        <Sheet title="Settings" tone="yellow" icon={<SlidersHorizontal />} onClose={() => setSettings(false)}>
          <div className="setting">
            <span className="label">Game</span>
            <div className="segmented" role="group" aria-label="Game">
              {MODES.map(([mode, name]) => (
                <button key={mode} type="button" aria-pressed={mode === played} disabled={!isHost && mode !== played} onClick={() => isHost && mode !== played && setMode(code, mode)}>{name}</button>
              ))}
            </div>
          </div>
          {duel ? (
            <>
              <Setting label="Rounds to win" unit="" values={DUEL_ROUNDS} value={meta.rules.killLimit} disabled={!isHost} onPick={(v) => setRules(code, { killLimit: v })} />
              <ol className="how">
                <li>Stand back to back and both tap Ready.</li>
                <li>Walk {DUEL.steps} steps as the phones count, then stop.</li>
                <li>At the horn, turn and fire. One hit wins the round, with any gun.</li>
                <li>Fire before the horn and you lose the round.</li>
              </ol>
            </>
          ) : played === 'rounds' ? (
            <>
              <Setting label="Rounds to win" unit="" values={ROUNDS_TO_WIN} value={meta.rules.killLimit} disabled={!isHost} onPick={(v) => setRules(code, { killLimit: v })} />
              <Setting label="Break between rounds" unit="s" values={BREAKS} value={meta.rules.respawnMs / 1000} disabled={!isHost} onPick={(v) => setRules(code, { respawnMs: v * 1000 })} />
              <ol className="how">
                <li>One kill ends the round, and both of you stop.</li>
                <li>Whoever got it sees the replay and can save it.</li>
                <li>If you both tap Continue, the next round starts sooner.</li>
              </ol>
            </>
          ) : (
            <>
              <Setting label="Game length" unit="min" values={LENGTHS} value={meta.rules.durationMs / 60000} disabled={!isHost} onPick={(v) => setRules(code, { durationMs: v * 60000 })} />
              <Setting label="Kills to win" unit="" values={KILL_LIMITS} value={meta.rules.killLimit} disabled={!isHost} onPick={(v) => setRules(code, { killLimit: v })} />
              <Setting label="Respawn time" unit="s" values={RESPAWNS} value={meta.rules.respawnMs / 1000} disabled={!isHost} onPick={(v) => setRules(code, { respawnMs: v * 1000 })} />
            </>
          )}
          {!isHost && <p className="small muted">Only the host can change these.</p>}
          {clipsOpen && (
            <div className="setting">
              <span className="label">Clips of you</span>
              <div className="segmented" role="group" aria-label="Clips of you">
                <button type="button" aria-pressed={!optedOut} onClick={() => setOptOut(uid, false)}>Can be posted</button>
                <button type="button" aria-pressed={optedOut} onClick={() => setOptOut(uid, true)}>Can't</button>
              </div>
            </div>
          )}
        </Sheet>
      )}
    </main>
  );
}

function Setting(props: { label: string; unit: string; values: number[]; value: number; disabled: boolean; onPick: (v: number) => void }) {
  return (
    <div className="setting">
      <span className="label">{props.label}</span>
      <div className="segmented" role="group" aria-label={props.label}>
        {props.values.map((v) => (
          <button key={v} type="button" aria-pressed={v === props.value} disabled={props.disabled && v !== props.value} onClick={() => !props.disabled && props.onPick(v)}>
            {v}{props.unit ? ` ${props.unit}` : ''}
          </button>
        ))}
      </div>
    </div>
  );
}
