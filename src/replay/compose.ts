// Turns a kill into an MP4: opens the recorded video, plays it along the clip's timeline, draws
// the gun and everything else over each picture, and compresses the result with the sound.
// Loaded only when a clip is made, so nobody downloads the video library to play.
import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, canEncodeAudio } from 'mediabunny';
import { GRENADE } from '../game/grenade.ts';
import { gun as gunById } from '../game/guns.ts';
import { FILE_NAME } from '../ui/brand.ts';
import { SPREAD } from '../ui/Gun.tsx';
import { poseAt } from '../ui/viewmodel/pose.ts';
import { ViewModel } from '../ui/viewmodel/viewmodel.ts';
import { clipSound } from './clipSound.ts';
import { Film } from './film.ts';
import { LANDS_MS, killLine, type Footage, type Kill } from './kill.ts';
import { BLAST_MS, MARKER_MS, PX, TRACER_MS, drawBlast, drawCall, drawCard, drawCrosshair, drawFinalBanner, drawGrenade, drawHitMarker, drawPicture, drawStamp, drawTracer, loadFonts, place, type Words } from './paint.ts';
import { H264 } from './recorder.ts';
import { CLIP, matchTimeAt, speedAt, timelineFor, zoomAt, type Timeline } from './timeline.ts';

const { width: W, height: H, fps: FPS } = CLIP;
/** The encoder gets this long for one picture before the clip is given up. */
const STUCK_MS = 8000;

export interface ComposeOptions {
  /** The kill that won the match. */
  final: boolean;
  caption: string;
  signal: AbortSignal;
  onProgress: (done: number) => void;
}

/** What the match had over the camera at `t` seconds, under the gun. */
function drawOver(ctx: CanvasRenderingContext2D, kill: Kill, tl: Timeline, t: number, now: number, muzzle: [number, number]) {
  const z = zoomAt(tl, t, kill.area);
  const aim = place(z, 0.5, 0.5);
  const target = kill.via === 'grenade' ? place(z, kill.area.x + kill.area.w / 2, kill.area.y + kill.area.h / 2) : aim;
  for (const e of kill.gunEvents) {
    if (e.kind !== 'shot' || now < e.at || now - e.at >= TRACER_MS) continue;
    for (const [dx, dy] of SPREAD[kill.gun] ?? [[0, 0]]) drawTracer(ctx, muzzle, [aim[0] + dx * PX, aim[1] + dy * PX], now - e.at);
  }
  if (t < tl.freezeAt) drawCrosshair(ctx, aim, kill.aims.findLast((a) => a.at <= now)?.lock ?? false);
  if (kill.via === 'grenade') {
    drawGrenade(ctx, target, now - (kill.at - GRENADE.fuseMs), GRENADE.flightMs, GRENADE.fuseMs);
    if (now - kill.at < BLAST_MS) drawBlast(ctx, target, now - kill.at);
  }
  for (const h of kill.hits) if (h.at < kill.at - 1) drawHitMarker(ctx, aim, now - h.at - LANDS_MS, false, h.head);
  // The one that did it stays longer: it's what the slow motion is for.
  drawHitMarker(ctx, aim, ((now - kill.at - LANDS_MS) * MARKER_MS) / 420, true, kill.head);
}

const withLimit = <T>(work: Promise<T>, ms: number, what: string): Promise<T> => {
  let timer = 0;
  return Promise.race([work, new Promise<never>((_, no) => (timer = window.setTimeout(() => no(new Error(`${what} is stuck`)), ms)))]).finally(() => clearTimeout(timer));
};

/** Phones before iOS 26 can't make AAC sound themselves. */
export async function loadEncoder() {
  if (!(await canEncodeAudio('aac'))) (await import('@mediabunny/aac-encoder')).registerAacEncoder();
}

export async function compose(kill: Kill & { footage: Footage }, o: ComposeOptions): Promise<File> {
  const { chunks } = kill.footage;
  const tl = timelineFor(kill.at, chunks[0].at, chunks.at(-1)!.at);
  if (!tl) throw new Error('Too little was recorded');
  await loadFonts();
  const sound = await clipSound(kill, tl);
  await loadEncoder();
  o.signal.throwIfAborted();

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const g = gunById(kill.gun);
  const horn = kill.sounds.find((s) => s.name === 'horn');
  const words: Words = { by: kill.by, target: kill.target, caption: o.caption, how: killLine(kill, o.caption) };

  const picture = new CanvasSource(canvas, { codec: 'avc', fullCodecString: H264, bitrate: 6_000_000, keyFrameInterval: 1 });
  const track = new AudioBufferSource({ codec: 'aac', bitrate: 128_000 });
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  output.addVideoTrack(picture, { frameRate: FPS });
  output.addAudioTrack(track);

  // If a phone can't draw the gun, the clip goes without it, like the game does.
  let gun: ViewModel | null = null;
  const gunCanvas = document.createElement('canvas');
  try {
    gun = new ViewModel(gunCanvas);
    gun.setGun(kill.gun);
    const screen = { w: W / PX, h: H / PX };
    gun.resize({ x: 0, y: 0, ...screen }, screen, screen.h, PX);
  } catch {
    gun = null;
  }

  const film = new Film(kill.footage);
  try {
    await output.start();
    const frames = Math.round(tl.duration * FPS);
    const heard = track.add(sound).then(() => track.close());
    heard.catch(() => {});
    for (let i = 0; i < frames; i++) {
      o.signal.throwIfAborted();
      const t = i / FPS;
      if (t >= tl.cardAt) drawCard(ctx);
      else {
        const now = matchTimeAt(tl, t);
        const { before, after, part } = await withLimit(film.at(now), STUCK_MS, 'The recording');
        const z = zoomAt(tl, t, kill.area);
        // The camera took 30 pictures a second. In slow motion the ones between are blended.
        const slow = speedAt(tl, t) < 0.6;
        drawPicture(ctx, !slow && part > 0.5 && after ? after : before, z);
        if (slow && after && part > 0) drawPicture(ctx, after, z, part);
        let muzzle: [number, number] = [W * 0.6, H * 0.8];
        if (gun) {
          gun.draw(poseAt(g, now, kill.gunEvents));
          const [mx, my] = gun.muzzle();
          muzzle = [mx * PX, my * PX];
        }
        drawOver(ctx, kill, tl, t, now, muzzle);
        if (gun) ctx.drawImage(gunCanvas, 0, 0, W, H);
        if (horn && t < tl.freezeAt) drawCall(ctx, now - horn.at);
        drawStamp(ctx, t - tl.freezeAt, words);
        if (o.final) drawFinalBanner(ctx, t);
      }
      await withLimit(picture.add(t, 1 / FPS), STUCK_MS, 'The encoder');
      if (i % 3 === 0) {
        o.onProgress((i / frames) * 0.98);
        // Lets the page draw and answer taps.
        await new Promise((r) => setTimeout(r));
      }
    }
    picture.close();
    await heard;
    await withLimit(output.finalize(), STUCK_MS, 'The encoder');
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  } finally {
    film.close();
    gun?.dispose();
  }
  return new File([(output.target as BufferTarget).buffer!], `${FILE_NAME}-clip.mp4`, { type: 'video/mp4' });
}
