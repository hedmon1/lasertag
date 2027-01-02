// Under the first screen of the home page: scroll down, and a building flies together out of
// blocks with a replay playing on its screen. Then the next one, out of the pieces of the last.
// They're the clips with the most upvotes today, and you can vote right here. Without any, they're
// the replays saved on this phone, and then the game's own examples.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ArrowBigUp, Clapperboard, Eye, Play, Share2 } from 'lucide-react';
import { dayOf } from '../../clips/api.ts';
import { hasJoined, useAccount } from '../../clips/account.ts';
import { useLiveCard, useTopClips, useVotes, type FeedClip } from '../../clips/feed.ts';
import { ask, fileUrl, useClipsOpen } from '../../clips/server.ts';
import { ago, short } from '../../clips/text.ts';
import { IN_APP } from '../../native.ts';
import { useClips, type Clip } from '../../replay/clips.ts';
import { killLine } from '../../replay/kill.ts';
import { AccountSheet } from '../AccountSheet.tsx';
import { GAME_NAME } from '../brand.ts';
import { useKillSheets } from '../Clips.tsx';
import { Killcam } from '../Killcam.tsx';
import { LinkButton } from '../LinkButton.tsx';
import { clipLink, go } from '../router.ts';
import { BUILDS, type Sign } from './blocks.ts';
import { onto, type Point } from './corners.ts';
import { TAKES, towards, wanted } from './pace.ts';
import { Stage } from './stage.ts';

const N = BUILDS.length;
/** What a clip is laid out at, before it's put on its screen (CSS px). */
const BOX: Point = [288, 512];

type Item = { kind: 'clip'; key: string; clip: FeedClip } | { kind: 'saved'; key: string; clip: Clip } | { kind: 'example'; key: string; n: number };

const examples = (canPost: boolean) => [
  'Win a round and the replay plays right away.',
  'Save the ones you like. They show up here.',
  canPost ? 'Post one after the match and people can vote on it.' : 'Share one as a video, or make a sticker of it.',
];

export function Showcase({ scroller }: { scroller: RefObject<HTMLElement | null> }) {
  // Google doesn't let people sign in inside an app, so there it's your own.
  const open = useClipsOpen() && !IN_APP;
  const top = useTopClips(open, N);
  const mine = useClips(), saved = mine.filter((c) => c.saved);
  const sheets = useKillSheets(mine);
  const me = useAccount(), votes = useVotes(me.uid);
  const [joining, setJoining] = useState<(() => void) | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 4000);
    return () => clearTimeout(t);
  }, [note]);

  const items: Item[] = top?.length
    ? top.map((clip) => ({ kind: 'clip', key: clip.id, clip }))
    : [
        ...saved.map((clip) => ({ kind: 'saved' as const, key: clip.kill.id, clip })),
        ...Array.from({ length: N }, (_, n) => ({ kind: 'example' as const, key: `example ${n}`, n })),
      ].slice(0, N);
  const title = !top?.length ? 'Kill replays' : dayOf(top[0].at) === dayOf(Date.now()) ? 'Top clips today' : 'Top clips';
  // Not until it's known what goes on the screens: a building doesn't change once it's up.
  const known = !open || top !== null;

  const vote = (id: string, up: boolean) => {
    const send = () => void ask({ do: 'vote', id, up }).catch((e) => setNote((e as Error).message));
    if (hasJoined(me)) send();
    else setJoining(() => send);
  };
  const toTop = () => scroller.current?.scrollTo({ top: 0, behavior: 'smooth' });

  return (
    <>
      {known && (
        <Buildings
          key={items.map((i) => i.key).join()}
          scroller={scroller}
          title={title}
          more={mine.length > 0 && <button className="btn btn-small" onClick={() => sheets.show(mine[0].kill.id)}><Clapperboard />Replays ({mine.length})</button>}
          signs={items.map((x, i) => (x.kind === 'clip' ? ((i + 1) as Sign) : 'aim'))}
          screen={(i, on) => {
            const x = items[i];
            if (x.kind === 'saved') return on ? <Killcam clip={x.clip} again={1.6} /> : x.clip.kill.photo && <img src={x.clip.kill.photo} alt="" />;
            const [src, poster] = x.kind === 'clip' ? [fileUrl(x.clip.file, '.mp4'), fileUrl(x.clip.file, '.jpg')] : [`/examples/${x.n + 1}.mp4`, `/examples/${x.n + 1}.jpg`];
            return <Film src={src} poster={poster} on={on} />;
          }}
          side={(i, on) => {
            const x = items[i];
            if (x.kind === 'clip') return <Voting clip={x.clip} place={i + 1} on={on} voted={x.clip.id in votes} vote={(up) => vote(x.clip.id, up)} />;
            if (x.kind === 'saved') {
              const { kill, caption } = x.clip;
              return <Words who={`You got ${kill.target}`} when={ago(kill.when)} say={caption} how={killLine(kill, caption)}><button className="btn btn-cyan" onClick={() => sheets.show(kill.id)}><Eye />Open</button></Words>;
            }
            return <Words who="Example" say={examples(open)[x.n]}><button className="btn btn-primary" onClick={toTop}><Play />Play</button></Words>;
          }}
        />
      )}
      {note && <div className="note reel-note" role="status">{note}</div>}
      {joining && <AccountSheet then={joining} onClose={() => setJoining(null)} />}
      {sheets.sheets}
    </>
  );
}

function Words({ who, when, say, how, children }: { who: string; when?: string; say: string; how?: string; children: ReactNode }) {
  return (
    <>
      <p className="show-who"><b>{who}</b>{when && <small>{when}</small>}</p>
      <p className="show-say">{say}{how && <small>{how}</small>}</p>
      <div className="show-acts">{children}</div>
    </>
  );
}

function Voting({ clip, place, on, voted, vote }: { clip: FeedClip; place: number; on: boolean; voted: boolean; vote: (up: boolean) => void }) {
  const live = useLiveCard(clip, on), card = live ?? clip;
  if (live === null) return <Words who="This clip is gone" say="It was removed.">{null}</Words>;
  return (
    <Words who={`${place}. ${card.name}`} when={ago(card.at)} say={card.caption}>
      <button className={`btn${voted ? ' btn-primary' : ''}`} aria-pressed={voted} aria-label={`Upvote, ${card.votes}`} onClick={() => vote(!voted)}><ArrowBigUp />{short(card.votes)}</button>
      <button className="btn btn-cyan" onClick={() => go(`clips/${clip.id}`)}><Play />Watch</button>
      <LinkButton url={clipLink(clip.id)} text={card.caption || GAME_NAME} icon={<Share2 />}>Share</LinkButton>
    </Words>
  );
}

/** Always without sound here: Watch has it. */
function Film({ src, poster, on }: { src: string; poster: string; on: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = video.current!;
    if (!on || matchMedia('(prefers-reduced-motion: reduce)').matches) return v.pause();
    v.currentTime = 0;
    v.play().catch(() => {});
  }, [on]);
  return <video ref={video} src={src} poster={poster} muted loop playsInline preload={on ? 'auto' : 'metadata'} data-testid="show-video" />;
}

interface BuildingsProps {
  scroller: RefObject<HTMLElement | null>;
  title: string;
  more: ReactNode;
  signs: Sign[];
  screen: (i: number, on: boolean) => ReactNode;
  side: (i: number, on: boolean) => ReactNode;
}

function Buildings({ scroller, title, more, signs, screen, side }: BuildingsProps) {
  const n = signs.length;
  const section = useRef<HTMLElement>(null), pinned = useRef<HTMLDivElement>(null), room = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const screens = useRef<(HTMLDivElement | null)[]>([]);
  /** The one on now, and whether any of this is on screen. */
  const [at, setAt] = useState(0);
  const [near, setNear] = useState(false);
  const [flat, setFlat] = useState(false);

  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: scroller.current });
    seen.observe(section.current!);
    return () => seen.disconnect();
  }, [scroller]);

  useEffect(() => {
    if (!near) return;
    const box = scroller.current!, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let stage: Stage | null = null;
    try {
      stage = new Stage(canvas.current!, signs.map((sign, i) => BUILDS[i](sign)));
    } catch (e) {
      // No 3D here: then it's the clip in a frame.
      console.warn('The buildings need WebGL', e);
      setFlat(true);
    }

    let fitted = { x: 0, y: 0, w: 1, h: 1 };
    // React takes these away a moment before it stops the effect, so both check.
    const fit = () => {
      if (!pinned.current || !room.current) return;
      const all = pinned.current.getBoundingClientRect(), r = room.current.getBoundingClientRect();
      fitted = { x: r.left - all.left, y: r.top - all.top, w: r.width, h: r.height };
      stage?.resize(all.width, all.height, fitted, Math.min(2, devicePixelRatio));
    };
    const sizes = new ResizeObserver(fit);
    sizes.observe(pinned.current!);
    sizes.observe(room.current!);
    fit();

    const aim = { x: 0, y: 0 }, look = { x: 0, y: 0 };
    const follow = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      aim.x = (e.clientX / innerWidth) * 2 - 1;
      aim.y = (e.clientY / innerHeight) * 2 - 1;
    };
    window.addEventListener('pointermove', follow);

    const now = signs.map(() => ({ built: 0, gone: 0, open: 0 }));
    let raf = 0, last = performance.now();
    const frame = (ms: number) => {
      if (!section.current) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (ms - last) / 1000), s = ms / 1000;
      last = ms;
      const pos = (box.scrollTop - section.current.offsetTop) / box.clientHeight, on = Math.min(n - 1, Math.max(0, Math.round(pos)));
      setAt(on);
      look.x += (aim.x - look.x) * Math.min(1, dt * 5);
      look.y += (aim.y - look.y) * Math.min(1, dt * 5);
      for (const [i, b] of now.entries()) {
        const want = wanted(pos, i, n);
        if (still || !stage) Object.assign(b, { built: i === on ? 1 : 0, gone: 0, open: i === on ? 1 : 0 });
        else {
          b.built = towards(b.built, want.built, dt / TAKES.building);
          b.gone = towards(b.gone, want.gone, dt / TAKES.leaving);
          b.open = b.built < 1 || b.gone > 0 ? 0 : towards(b.open, 1, dt / 0.5);
        }
        const turn = still ? 0 : (1 - b.built) * -0.9 + Math.sin(s * 0.55) * 0.13 + look.x * 0.22;
        stage?.set(i, { ...b, yaw: turn, pitch: 0.07 + look.y * 0.07 });
        const el = screens.current[i];
        if (!el) continue;
        el.style.visibility = b.open > 0 ? 'visible' : 'hidden';
        if (b.open > 0) el.style.transform = onto(BOX, stage ? stage.corners(i) : middle(fitted));
      }
      stage?.draw(s);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      sizes.disconnect();
      window.removeEventListener('pointermove', follow);
      stage?.dispose();
    };
  }, [near]);

  return (
    <section className={`show${flat ? ' flat' : ''}`} ref={section} style={{ height: `${n * 100}dvh` }} aria-label={title} data-testid="showcase">
      {/* Where scrolling comes to rest. */}
      {signs.map((_, i) => <div key={i} className="show-stop" style={{ top: `${i * 100}dvh` }} />)}
      <div className="show-pin" ref={pinned}>
        {signs.map((_, i) => (
          <div key={i} className="show-screen" ref={(el) => void (screens.current[i] = el)} style={{ width: BOX[0], height: BOX[1], visibility: 'hidden' }}>
            {near && Math.abs(i - at) <= 1 && screen(i, i === at)}
          </div>
        ))}
        {/* A new one each time: a canvas can't be used again once its 3D is thrown away. */}
        <canvas key={String(near)} ref={canvas} aria-hidden />
        <header className="show-bar">
          <h2>{title}</h2>
          {more}
        </header>
        <div className="show-room" ref={room} />
        <div className="show-sides">
          {signs.map((_, i) => (
            <article key={i} className="show-side" data-testid="show-side" data-on={i === at || undefined} inert={i !== at}>{side(i, near && i === at)}</article>
          ))}
        </div>
        {n > 1 && <div className="show-dots" aria-hidden>{signs.map((_, i) => <i key={i} data-on={i === at || undefined} />)}</div>}
      </div>
    </section>
  );
}

/** An upright 9:16 frame in the middle of the room. */
function middle({ x, y, w, h }: { x: number; y: number; w: number; h: number }): [Point, Point, Point, Point] {
  const high = Math.min(h * 0.94, (w * 0.8 * 16) / 9), wide = (high * 9) / 16, l = x + (w - wide) / 2, t = y + (h - high) / 2;
  return [[l, t], [l + wide, t], [l + wide, t + high], [l, t + high]];
}
