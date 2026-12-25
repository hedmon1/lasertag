import { useState } from 'react';
import { CircleQuestionMark, Crosshair, Eye, Footprints, LogIn, Plus, Ruler, Target, UserRound, Users } from 'lucide-react';
import { cleanName, createGame, isGameCode, joinGame, normalizeCode, readMeta } from '../net/game.ts';
import { useUid } from '../net/useGame.ts';
import { usingEmulators } from '../net/firebase.ts';
import { go } from '../ui/router.ts';
import { load, save } from '../ui/storage.ts';
import { AttractScene, ControlDeck } from '../ui/Arcade.tsx';
import { GunTile } from '../ui/GunTile.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { savedGun } from '../ui/loadout.ts';
import { askForMotion } from '../ui/viewmodel/motion.ts';
import { gun as gunById } from '../game/guns.ts';

export function Home() {
  const { uid, error: authError } = useUid();
  const [name, setName] = useState(() => load('name'));
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [equipped] = useState(() => gunById(savedGun()));

  const nameOk = cleanName(name).length > 0;

  async function onCreate() {
    if (!uid || !nameOk) return;
    askForMotion();
    setBusy('create');
    setError(null);
    save('name', cleanName(name));
    try {
      go(`g/${await createGame(uid, name, equipped.id)}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  async function onJoin() {
    const c = normalizeCode(code);
    if (!uid || !nameOk || !isGameCode(c)) return;
    askForMotion();
    setBusy('join');
    setError(null);
    save('name', cleanName(name));
    try {
      const meta = await readMeta(c);
      if (!meta) throw new Error(`No game with code ${c}.`);
      try {
        await joinGame(c, uid, name, equipped.id);
      } catch (e) {
        // Already in this game (for example after a reload): just go back in.
        if (meta.state === 'lobby') throw e;
      }
      go(`g/${c}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  return (
    <main className="page fit home">
      {/* Takes whatever height is left: just the title on a small phone, the whole cabinet on a tall one. */}
      <section className="cabinet">
        <div className="marquee">
          <div className="bulbs" aria-hidden />
          <h1 className="marquee-title"><span>Laser</span> <span className="hl">Tag</span></h1>
          <p className="marquee-sub">2 players, phone cameras</p>
          <div className="bulbs" aria-hidden />
        </div>
        <div className="bezel">
          <div className="screen">
            <AttractScene />
          </div>
        </div>
        <ControlDeck />
      </section>

      <section className="play">
        <label>
          <span className="label">
            Your name
            {!nameOk && <span className="label-hint">Enter it to play</span>}
          </span>
          <span className="field">
            <UserRound aria-hidden />
            <input className="input" value={name} maxLength={16} autoComplete="nickname" placeholder="Name" onChange={(e) => setName(e.target.value)} />
          </span>
        </label>
        <button className="btn btn-primary btn-block" disabled={!uid || !nameOk || !!busy} onClick={onCreate}>
          <Plus />
          {busy === 'create' ? 'Creating…' : 'Create game'}
        </button>
        <div className="divider">or join with a code</div>
        <div className="row">
          <input
            className="input input-code grow"
            value={code}
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="CODE"
            aria-label="Game code"
            onChange={(e) => setCode(normalizeCode(e.target.value))}
            onKeyDown={(e) => e.key === 'Enter' && onJoin()}
          />
          <button className="btn btn-cyan" style={{ alignSelf: 'stretch' }} disabled={!uid || !nameOk || !isGameCode(code) || !!busy} onClick={onJoin}>
            <LogIn />
            {busy === 'join' ? 'Joining…' : 'Join'}
          </button>
        </div>
        {(error || authError) && <div className="error">{error ?? authError}</div>}
      </section>

      <section className="extras">
        <GunTile gun={equipped} action="Armory" href="#/armory" />
        <div className="row">
          <a className="btn btn-small grow" href="#/practice" onClick={askForMotion}><Target />Practice</a>
          <button className="btn btn-small grow" onClick={() => setHelp(true)}><CircleQuestionMark />Help</button>
        </div>
      </section>

      {help && (
        <Sheet title="How to play" tone="yellow" icon={<CircleQuestionMark />} onClose={() => setHelp(false)}>
          <ol className="steps">
            <li><span className="step-icon"><Users /></span>One player creates a game. The other joins with its 4-letter code.</li>
            <li><span className="step-icon"><Footprints /></span>Spread out. Hold your phone like a blaster, with the camera facing away from you.</li>
            <li><span className="step-icon"><Crosshair /></span>Put the crosshair on the other player and press Fire. The AI checks that the crosshair is on a person. Enough hits and they are out for a few seconds: four with the pistol, two with the shotgun. Press Flash with them anywhere in view to white out their screen for a few seconds.</li>
            <li><span className="step-icon"><Eye /></span>Play where only the two of you are in view: anyone under the crosshair counts as a hit.</li>
          </ol>
          <div className="row">
            <p className="grow muted">See how far away your camera can spot someone.</p>
            <a className="btn btn-small" href="#/range"><Ruler />Range test</a>
          </div>
          {usingEmulators && (
            <p className="small muted">Local test mode: games run on this computer's Firebase emulators.</p>
          )}
        </Sheet>
      )}
    </main>
  );
}
