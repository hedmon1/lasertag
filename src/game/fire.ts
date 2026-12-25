// One shot or flashbang, from camera to outcome. Network and ammo live in the screens (and useWeapon).
import type { PeoplePipeline } from '../detect/peoplePipeline.ts';
import { SHOT_WINDOW_AFTER_MS } from './constants.ts';
import { FLASH } from './flash.ts';
import { GRENADE } from './grenade.ts';
import { resolveBlast, resolveFlash, resolveShot, type PeopleFrame, type ShotOutcome } from './personHit.ts';

export interface FireOptions {
  pipeline: PeoplePipeline;
  video: HTMLVideoElement;
  /** How much the frames themselves are zoomed (1 when only the view is magnified). */
  frameZoom: number;
  /** The gun's hit width and range. */
  hitWidth: number;
  rangeM: number | null;
}

export interface FireResult {
  outcome: ShotOutcome;
  fireTime: number;
  /** The size of the camera's picture then, which the outcome's box is in. */
  width: number;
  height: number;
  /** JPEG data URL of the crosshair area at the moment of the press. */
  killcam: () => string | null;
}

const KILLCAM_PX = 360;

/**
 * The detector's frames around a press: the ones from before it (a stall would otherwise age
 * them out), the press frame itself, then the frames just after it. `width` and `height` are the
 * shape they were filmed in: if the phone is turned mid-shot, later frames have another shape and
 * are left out.
 */
async function framesAround(pipeline: PeoplePipeline, video: HTMLVideoElement, time: number): Promise<{ frames: PeopleFrame[]; width: number; height: number }> {
  const width = video.videoWidth, height = video.videoHeight;
  const before = pipeline.frames.slice();
  const pressed = pipeline.detectNow();
  await pipeline.waitForFrameAfter(time + SHOT_WINDOW_AFTER_MS, SHOT_WINDOW_AFTER_MS + 160);
  const turned = video.videoWidth !== width || video.videoHeight !== height;
  const after = turned ? (pressed ? [pressed] : []) : pipeline.frames.filter((f) => !before.includes(f));
  return { frames: [...before, ...after], width, height };
}

/** Kill cam: grabs the middle of the view now; encodes it only if asked (the shot eliminated someone). */
function grabKillcam(video: HTMLVideoElement): () => string | null {
  const vw = video.videoWidth, vh = video.videoHeight;
  const cam = document.createElement('canvas');
  cam.width = cam.height = KILLCAM_PX;
  const crop = Math.round(Math.min(vw, vh) * 0.6);
  cam.getContext('2d')?.drawImage(video, (vw - crop) / 2, (vh - crop) / 2, crop, crop, 0, 0, KILLCAM_PX, KILLCAM_PX);
  return () => {
    try {
      return cam.toDataURL('image/jpeg', 0.62);
    } catch {
      return null;
    }
  };
}

export async function fire(o: FireOptions): Promise<FireResult> {
  const fireTime = performance.now();
  const killcam = grabKillcam(o.video);
  const { frames, width, height } = await framesAround(o.pipeline, o.video, fireTime);
  const outcome = resolveShot({ aim: { x: width / 2, y: height / 2 }, fireTime, frames, frameWidth: width, frameHeight: height, zoom: o.frameZoom, hitWidth: o.hitWidth, rangeM: o.rangeM });
  return { outcome, fireTime, width, height, killcam };
}

/** A flashbang: did it catch anyone in view? */
export async function throwFlash(o: Pick<FireOptions, 'pipeline' | 'video' | 'frameZoom'>): Promise<ShotOutcome> {
  const throwTime = performance.now();
  const { frames, width, height } = await framesAround(o.pipeline, o.video, throwTime);
  return resolveFlash({ throwTime, frames, frameWidth: width, frameHeight: height, zoom: o.frameZoom, rangeM: FLASH.rangeM });
}

/** A grenade going off now: did the blast catch anyone in view? */
export async function blast(o: Pick<FireOptions, 'pipeline' | 'video' | 'frameZoom'>): Promise<FireResult> {
  const fireTime = performance.now();
  const killcam = grabKillcam(o.video);
  const { frames, width, height } = await framesAround(o.pipeline, o.video, fireTime);
  const outcome = resolveBlast({ throwTime: fireTime, frames, frameWidth: width, frameHeight: height, zoom: o.frameZoom, rangeM: GRENADE.far.m });
  return { outcome, fireTime, width, height, killcam };
}
