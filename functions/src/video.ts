// What happens to the video itself. It has to look like a clip the game made, and what goes on
// the page is never the file that was sent: it's made again from its pictures and sound, smaller.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import ffmpegFile from 'ffmpeg-static';
import { BufferSource, Input, MP4 } from 'mediabunny';
import { UPLOAD } from '../../src/clips/api.ts';
import { CLIP } from '../../src/replay/timeline.ts';
import { Refused } from './refused.ts';

const run = promisify(execFile);

/** On the page: half the size on a side, so a view costs 1 to 2 MB. */
const W = 540, H = 960, FPS = 30;
/** How many pictures are checked. */
export const LOOKS = 4;

const NOT_A_CLIP = 'Only clips made by the game can be posted.';

/** Reads the file's own description. Refuses what the game can't have made. */
export async function checkClip(bytes: Uint8Array): Promise<void> {
  if (bytes.length > UPLOAD.maxBytes) throw new Refused('invalid-argument', 'This clip is too big to post.');
  let fine = false;
  try {
    const input = new Input({ source: new BufferSource(bytes), formats: [MP4] });
    const tracks = await input.getTracks();
    const picture = await input.getPrimaryVideoTrack();
    const secs = await input.computeDuration();
    fine =
      !!picture &&
      tracks.length <= 2 &&
      tracks.filter((t) => t.isVideoTrack()).length === 1 &&
      (await picture.getCodec()) === 'avc' &&
      (await picture.getDisplayWidth()) === CLIP.width &&
      (await picture.getDisplayHeight()) === CLIP.height &&
      secs >= UPLOAD.minS && secs <= UPLOAD.maxS;
    input.dispose();
  } catch {
    // Not an MP4, or a broken one.
  }
  if (!fine) throw new Refused('invalid-argument', NOT_A_CLIP);
}

export interface MadeClip {
  mp4: Buffer;
  /** The freeze frame, as tall as the clip. */
  jpg: Buffer;
  /** The same for link previews in chats, which are 1200 by 630. */
  wide: Buffer;
  /** Pictures from all through it, for the check. */
  looks: Buffer[];
  secs: number;
}

const ffmpeg = async (args: string[]) => {
  await run(ffmpegFile as unknown as string, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', ...args], { timeout: 60_000, killSignal: 'SIGKILL', maxBuffer: 1 << 20 });
};

/** One from each quarter of the clip, never the same moments, so nobody can plan around them. */
export function lookAt(frames: number, random = Math.random): number[] {
  return Array.from({ length: LOOKS }, (_, i) => Math.min(frames - 1, Math.floor(((i + random()) * frames) / LOOKS)));
}

/** Makes the clip again from `input` in `dir`. */
export async function remake(dir: string, input: string): Promise<MadeClip> {
  const at = (name: string) => join(dir, name);
  try {
    await ffmpeg([
      // Only ever a plain MP4 file with H.264 in it, and no bigger than the game's.
      '-protocol_whitelist', 'file', '-max_pixels', String(CLIP.width * CLIP.height), '-f', 'mov', '-c:v', 'h264', '-i', input,
      '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1', '-t', String(UPLOAD.maxS),
      '-vf', `scale=${W}:${H},fps=${FPS},format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'main', '-crf', '26', '-maxrate', '1800k', '-bufsize', '3600k', '-g', String(FPS * 2),
      '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-ar', '44100', '-movflags', '+faststart', at('clip.mp4'),
    ]);
  } catch (e) {
    if ((e as { killed?: boolean }).killed) throw e;
    throw new Refused('invalid-argument', NOT_A_CLIP);
  }
  const mp4 = await readFile(at('clip.mp4'));
  // What the file said about itself doesn't count any more. This is what's really in it.
  const made = new Input({ source: new BufferSource(mp4), formats: [MP4] });
  const secs = await made.computeDuration();
  made.dispose();
  if (secs < UPLOAD.minS) throw new Refused('invalid-argument', NOT_A_CLIP);
  const looks = lookAt(Math.floor(secs * FPS));
  // The stamp and the caption are up by the end of the freeze frame, before the end card.
  const still = Math.max(0, secs - CLIP.card - 0.3);
  await Promise.all([
    ffmpeg(['-i', at('clip.mp4'), '-vf', `select='${looks.map((n) => `eq(n,${n})`).join('+')}'`, '-fps_mode', 'vfr', '-q:v', '3', at('look%d.jpg')]),
    ffmpeg(['-ss', still.toFixed(2), '-i', at('clip.mp4'), '-frames:v', '1', '-q:v', '4', at('clip.jpg')]),
  ]);
  await ffmpeg([
    '-i', at('clip.jpg'), '-filter_complex',
    '[0]split[a][b];[a]scale=1200:630:force_original_aspect_ratio=increase,crop=1200:630,boxblur=20:2,eq=brightness=-0.12[back];[b]scale=-2:630[front];[back][front]overlay=(W-w)/2:0',
    '-q:v', '4', at('wide.jpg'),
  ]);
  return {
    mp4, secs: Math.round(secs * 10) / 10,
    jpg: await readFile(at('clip.jpg')),
    wide: await readFile(at('wide.jpg')),
    looks: await Promise.all(looks.map((_, i) => readFile(at(`look${i + 1}.jpg`)))),
  };
}
