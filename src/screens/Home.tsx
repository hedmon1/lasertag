import { Suspense, lazy, useEffect, useRef, useState, type ComponentType, type RefObject } from 'react';
import { ChevronDown, CircleQuestionMark, Clapperboard, Crosshair, Eye, Footprints, LogIn, Plus, Ruler, Target, Timer, UserRound, Users } from 'lucide-react';
import { useClipsOpen } from '../clips/server.ts';
import { cleanName, isGameCode, joinGame, normalizeCode, readMeta } from '../net/game.ts';
import { usingEmulators } from '../net/firebase.ts';
import { go } from '../ui/router.ts';
import { save } from '../ui/storage.ts';
import { BRAND } from '../ui/brand.ts';
import { useNewGame } from '../ui/useNewGame.ts';
import { AttractScene, ControlDeck } from '../ui/Arcade.tsx';
import { GunTile } from '../ui/GunTile.tsx';
import { PlayerCount } from '../ui/PlayerCount.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { StarringNotice } from '../ui/Starring.tsx';
import { IN_APP, webPage } from '../native.ts';
import { savedGun } from '../ui/loadout.ts';
import { askForMotion } from '../ui/viewmodel/motion.ts';
import { gun as gunById } from '../game/guns.ts';

// The 3D library comes with it, so it loads once the first screen is there.
// Without it, the page just ends there.
const Showcase = lazy<ComponentType<{ scroller: RefObject<HTMLElement | null> }>>(() => import('../ui/showcase/Showcase.tsx').then((m) => ({ default: m.Showcase }), () => ({ default: () => null })));

export function Home() {
  const { uid, name, setName, nameOk, creating, create, error, setError } = useNewGame();
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [help, setHelp] = useState(false);
  const clipsOpen = useClipsOpen();
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setMore(true), 600);
    return () => clearTimeout(t);
  }, []);
  const [equipped] = useState(() => gunById(savedGun()));

  async function onJoin() {
    const c = normalizeCode(code);
    if (!uid || !nameOk || !isGameCode(c)) return;
    askForMotion();
    setJoining(true);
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
      setJoining(false);
    }
  }

  return (
    <div className="home-scroll" ref={scroller} onScroll={() => setMore(true)}>
    <main className="page fit home">
      {/* Takes whatever height is left: just the title on a small phone, the whole cabinet on a tall one. */}
      <section className="cabinet">
        <div className="marquee">
          <div className="bulbs" aria-hidden />
          <h1 className="marquee-title"><span>{BRAND.name[0]}</span> <span className="hl">{BRAND.name[1]}</span></h1>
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
        <PlayerCount uid={uid} />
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
        <button className="btn btn-primary btn-block" disabled={!uid || !nameOk || creating || joining} onClick={create}>
          <Plus />
          {creating ? 'Creating…' : 'Create game'}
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
          <button className="btn btn-cyan" style={{ alignSelf: 'stretch' }} disabled={!uid || !nameOk || !isGameCode(code) || creating || joining} onClick={onJoin}>
            <LogIn />
            {joining ? 'Joining…' : 'Join'}
          </button>
        </div>
        {error && <div className="error">{error}</div>}
      </section>

      <section className="extras">
        <GunTile gun={equipped} action="Armory" href="#/armory" />
        <div className={`row${clipsOpen ? ' three' : ''}`}>
          {clipsOpen && <a className="btn btn-small grow" href={webPage('clips')}><Clapperboard />Clips</a>}
          <a className="btn btn-small grow" href="#/practice" onClick={askForMotion}><Target />Practice</a>
          <button className="btn btn-small grow" onClick={() => setHelp(true)}><CircleQuestionMark />Help</button>
        </div>
      </section>

      <button
        className="cue"
        onClick={() => {
          setMore(true);
          scroller.current?.scrollTo({ top: scroller.current.clientHeight, behavior: 'smooth' });
        }}
      >
        {clipsOpen && !IN_APP ? 'Top clips' : 'Kill replays'}<ChevronDown aria-hidden />
      </button>

      <StarringNotice />
      {help && (
        <Sheet title="How to play" tone="yellow" icon={<CircleQuestionMark />} onClose={() => setHelp(false)}>
          <ol className="steps">
            <li><span className="step-icon"><Users /></span>One player creates a game. The other joins with its 4-letter code.</li>
            <li><span className="step-icon"><Footprints /></span>Spread out. Hold your phone like a blaster, with the camera facing away from you.</li>
            <li><span className="step-icon"><Crosshair /></span>Put the crosshair on the other player and press Fire. The AI checks that the crosshair is on a person. Enough hits and they're out: four with the pistol, two with the shotgun. Press Flash with them anywhere in view to white out their screen for a few seconds.</li>
            <li><span className="step-icon"><Clapperboard /></span>After 3 seconds you're back in. First to 10 kills wins, or whoever has the most after 10 minutes. The replays of your kills are on the results screen, to save or share.</li>
            <li><span className="step-icon"><Timer /></span>The host can pick another game in the lobby. In Rounds, every kill ends the round and its replay plays straight away. In Quick Draw you walk ten steps back to back and turn at the horn, and one hit wins the round.</li>
            <li><span className="step-icon"><Eye /></span>Play where only the two of you are in view: anyone under the crosshair counts as a hit.</li>
          </ol>
          <div className="row">
            <p className="grow muted">See how far away your camera can spot someone.</p>
            <a className="btn btn-small" href="#/range"><Ruler />Range test</a>
          </div>
          <p className="small muted links"><a href="#/rules">Rules</a><a href="#/privacy">Privacy</a></p>
          {usingEmulators && (
            <p className="small muted">Local test mode: games run on this computer's Firebase emulators.</p>
          )}
        </Sheet>
      )}
    </main>
    {more ? <Suspense fallback={<div className="show-wait" />}><Showcase scroller={scroller} /></Suspense> : <div className="show-wait" />}
    </div>
  );
}
