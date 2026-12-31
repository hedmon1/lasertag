// The replay of a kill, right after it: the run-up and the shot, then the shot again from close up
// and slower (KILLCAM in replay/timeline.ts). It's drawn live from what the phone recorded, so
// nothing has to be made first.
import { useEffect, useRef, useState } from 'react';
import { clips, type Clip } from '../replay/clips.ts';
import { takesSound } from '../replay/clipSound.ts';
import { Film } from '../replay/film.ts';
import { loadFonts } from '../replay/paint.ts';
import type { KillScene } from '../replay/scene.ts';
import { CLIP, matchTimeAt, takeAt, takesLength, takesOf, timelineFor } from '../replay/timeline.ts';
import { playBuffer } from './sound.ts';

/** A cut between two takes: one white frame, fading. */
const CUT_S = 0.12;

interface Props {
  clip: Clip;
  final?: boolean;
  /** With the sounds of the match. */
  sound?: boolean;
  /** Starts again after this many seconds on the freeze frame. Without it, it stays there. */
  again?: number;
  className?: string;
}

/** Shows the photo until it runs, and if this phone can't play it. */
export function Killcam({ clip, final = clip.final, sound = false, again, className = '' }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);
  const { kill, caption } = clip;

  useEffect(() => {
    let gone = false, raf = 0, hush = () => {};
    const films: Film[] = [];
    let scene: KillScene | null = null;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

    (async () => {
      // With the 3D library in it, so it isn't part of the first download. The lobby gets it early.
      const [footage, { KillScene }] = await Promise.all([clips.footage(kill.id), import('../replay/scene.ts')]);
      const tl = footage && timelineFor(kill.at, footage.chunks[0].at, footage.chunks.at(-1)!.at);
      if (!footage || !tl || gone) return;
      await loadFonts();
      const ctx = canvas.current?.getContext('2d', { alpha: false });
      if (gone || !ctx) return;
      const takes = takesOf(tl), look = new KillScene(kill, tl, { final, caption });
      scene = look;
      const filmFor = (n: number) => films[n] ??= new Film(footage, matchTimeAt(tl, takes[n].from));
      const noise = sound ? takesSound(kill, tl, takes).catch(() => null) : null;

      let opening: Promise<unknown> | null = null;
      const paint = async (s: number) => {
        const { n, t, since } = takeAt(takes, s), { close, speed } = takes[n];
        if (n > 0) await opening;
        // Only as far as the end card, and never backwards.
        const at = Math.min(t, tl.cardAt - 0.01);
        const seen = await filmFor(n).at(matchTimeAt(tl, at));
        if (gone) return;
        look.draw(ctx, at, seen, { close, speed });
        if (n > 0 && since < CUT_S) {
          ctx.globalAlpha = 1 - since / CUT_S;
          ctx.fillStyle = '#f6f3ff';
          ctx.fillRect(0, 0, CLIP.width, CLIP.height);
          ctx.globalAlpha = 1;
        }
      };

      const end = takesLength(takes);
      if (still) {
        await paint(end + 1);
        if (!gone) setOn(true);
        return;
      }
      const play = async () => {
        await paint(0);
        if (gone) return;
        setOn(true);
        const from = performance.now();
        void noise?.then((b) => {
          if (b && !gone) hush = playBuffer(b, (performance.now() - from) / 1000);
        });
        // Opened while the first take plays, so the cut to it doesn't wait.
        opening = new Promise((done) => setTimeout(done, 1500)).then(() => (gone ? null : filmFor(1).at(matchTimeAt(tl, takes[1].from))));
        opening.catch(() => {});
        let busy = false;
        const step = () => {
          const s = (performance.now() - from) / 1000;
          if (gone) return;
          if (again !== undefined && s > end + again) {
            hush();
            films.splice(0).forEach((f) => f.close());
            return void play().catch(quit);
          }
          raf = requestAnimationFrame(step);
          // A phone that can't keep up skips pictures instead of falling behind.
          // By a second into the freeze frame everything on it stands still.
          if (busy || s > end + 1) return;
          busy = true;
          paint(s).catch(quit).finally(() => (busy = false));
        };
        raf = requestAnimationFrame(step);
      };
      await play();
    })().catch(quit);

    function quit(e: unknown) {
      if (gone) return;
      console.warn('The killcam stopped', e);
      cancelAnimationFrame(raf);
      hush();
      setOn(false);
    }
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      hush();
      films.forEach((f) => f.close());
      scene?.close();
    };
  }, [kill, caption, final, sound, again]);

  return (
    <div className={`replay ${className}`} data-testid="killcam-replay" data-on={on || undefined}>
      {!on && kill.photo && <img src={kill.photo} alt="" />}
      <canvas ref={canvas} width={CLIP.width} height={CLIP.height} role="img" aria-label={`Replay: you got ${kill.target}`} />
    </div>
  );
}
