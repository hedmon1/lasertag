// A close-up of the last person you hit, as sharp as the camera filmed them: the sticker is cut
// out of it. One picture, drawn over by the next hit, so a fast gun doesn't fill the memory.
import type { Area } from './timeline.ts';

export interface Portrait {
  /** A JPEG, and where the person is in it (0 to 1). */
  photo: Blob;
  box: Area;
}

/** The picture is this many times as big as the person, so an arm or a foot past the box is in it. */
const ROOM = 1.35;
const MAX_PX = 1024;

/** The square around someone, cut off at the edges of the camera's picture. */
export function closeUpOf(box: Area, width: number, height: number): Area {
  const side = Math.max(box.w, box.h) * ROOM;
  const x = Math.max(0, box.x + box.w / 2 - side / 2), y = Math.max(0, box.y + box.h / 2 - side / 2);
  return { x, y, w: Math.min(width, box.x + box.w / 2 + side / 2) - x, h: Math.min(height, box.y + box.h / 2 + side / 2) - y };
}

/** How much two boxes are the same one: 1 when they match, 0 when they don't touch. */
function overlap(a: Area, b: Area): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.w * a.h + b.w * b.h - w * h);
}

/** The same person among newer boxes: a shot takes a moment to judge, and they keep moving. */
export function findAgain<Box extends Area>(them: Box, boxes: Box[]): Box {
  const [best] = boxes.map((box) => ({ box, same: overlap(them, box) })).sort((a, b) => b.same - a.same);
  return best && best.same > 0.25 ? best.box : them;
}

export class CloseUp {
  private canvas: HTMLCanvasElement | null = null;
  private box: Area | null = null;

  /** Someone was hit: `box` is where they are in the video right now. */
  take(video: HTMLVideoElement, box: Area) {
    const at = closeUpOf(box, video.videoWidth, video.videoHeight);
    if (at.w < 1 || at.h < 1) return;
    const k = Math.min(1, MAX_PX / Math.max(at.w, at.h));
    const canvas = (this.canvas ??= document.createElement('canvas'));
    canvas.width = Math.round(at.w * k);
    canvas.height = Math.round(at.h * k);
    canvas.getContext('2d', { alpha: false })!.drawImage(video, at.x, at.y, at.w, at.h, 0, 0, canvas.width, canvas.height);
    this.box = { x: (box.x - at.x) / at.w, y: (box.y - at.y) / at.h, w: box.w / at.w, h: box.h / at.h };
  }

  /** The kill went through: the picture as it is now. */
  save(): Promise<Portrait | null> {
    const { canvas, box } = this;
    if (!canvas || !box) return Promise.resolve(null);
    return new Promise((done) => canvas.toBlob((photo) => done(photo && { photo, box }), 'image/jpeg', 0.92));
  }

  /** The match is over. Phones only free a picture's memory once it's made small. */
  drop() {
    if (this.canvas) this.canvas.width = this.canvas.height = 0;
    this.canvas = this.box = null;
  }
}
