// Turns a kill into an MP4: opens the recorded video, plays it along the clip's timeline, draws
// the gun and everything else over each picture, and compresses the result with the sound.
// Loaded only when a clip is made, so nobody downloads the video library to play.
import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, canEncodeAudio } from 'mediabunny';
import { FILE_NAME } from '../ui/brand.ts';
import { clipSound } from './clipSound.ts';
import { Film } from './film.ts';
import type { Footage, Kill } from './kill.ts';
import { loadFonts } from './paint.ts';
import { H264 } from './recorder.ts';
import { KillScene, type SceneOptions } from './scene.ts';
import { CLIP, matchTimeAt, timelineFor } from './timeline.ts';

const { width: W, height: H, fps: FPS } = CLIP;
/** The encoder gets this long for one picture before the clip is given up. */
const STUCK_MS = 8000;

export interface ComposeOptions extends SceneOptions {
  signal: AbortSignal;
  onProgress: (done: number) => void;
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

  const picture = new CanvasSource(canvas, { codec: 'avc', fullCodecString: H264, bitrate: 6_000_000, keyFrameInterval: 1 });
  const track = new AudioBufferSource({ codec: 'aac', bitrate: 128_000 });
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  output.addVideoTrack(picture, { frameRate: FPS });
  output.addAudioTrack(track);

  const scene = new KillScene(kill, tl, o), film = new Film(kill.footage);
  try {
    await output.start();
    const frames = Math.round(tl.duration * FPS);
    const heard = track.add(sound).then(() => track.close());
    heard.catch(() => {});
    for (let i = 0; i < frames; i++) {
      o.signal.throwIfAborted();
      const t = i / FPS;
      if (t >= tl.cardAt) scene.card(ctx);
      else scene.draw(ctx, t, await withLimit(film.at(matchTimeAt(tl, t)), STUCK_MS, 'The recording'));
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
    scene.close();
  }
  return new File([(output.target as BufferTarget).buffer!], `${FILE_NAME}-clip.mp4`, { type: 'video/mp4' });
}
