// Turns a kill into a sticker: the friend you eliminated, cut out of the photo, with a white rim,
// the ELIMINATED stamp, their name and the caption. A 512 px PNG with nothing behind it. If
// the cut-out isn't good enough, it's a framed photo instead.
// Loaded only when a sticker is made.
import { loadCutter } from '../detect/cutter.ts';
import { peopleAI } from '../detect/people.ts';
import { FILE_NAME } from '../ui/brand.ts';
import { boundsOf, dieCut, isClean, lift, measure, onlyThem } from './cutout.ts';
import { killLine, type KillFacts } from './kill.ts';
import { C, PIXEL, TERM, loadFonts, words } from './paint.ts';
import { findAgain, type Portrait } from './portrait.ts';
import type { Area } from './timeline.ts';

export const STICKER_PX = 512;
const S = STICKER_PX;
/** The white rim and the dark line around it. */
const RIM = 9, LINE = 3;
/** Kept clear at the edges of the PNG. */
const PAD = RIM + LINE + 2;
/** The person gets this much height above the stamp, and the stamp covers this much of them. */
const TALL = 352, COVERED = 26;
/** Of someone standing, this much shows: down to the knees, so the face is bigger. */
const SHOWS = 0.68;

export interface Sticker {
  file: File;
  /** Cut out, or a framed photo. */
  cut: boolean;
}

const canvasOf = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/** A photo from the camera, and the square around the person in it that the AI looks at. */
interface Shot {
  image: ImageBitmap;
  /** That square, and the person's box, in the photo's pixels. The square can reach past its edges. */
  square: Area;
  box: Area;
}

async function open(p: Portrait): Promise<Shot> {
  const image = await createImageBitmap(p.photo);
  // Someone running is out of their box by the time the picture is taken. There's time to look now.
  const look = canvasOf(image.width, image.height);
  look.getContext('2d', { willReadFrequently: true })!.drawImage(image, 0, 0);
  const then: Area = { x: p.box.x * image.width, y: p.box.y * image.height, w: p.box.w * image.width, h: p.box.h * image.height };
  const box = findAgain(then, peopleAI.get()?.detect(look) ?? []);
  const side = Math.max(box.w, box.h) * 1.25;
  return { image, box, square: { x: box.x + box.w / 2 - side / 2, y: box.y + box.h / 2 - side / 2, w: side, h: side } };
}

/** Dark photos come out lighter: people play in the evening. */
function brighten(ctx: CanvasRenderingContext2D) {
  const picture = ctx.getImageData(0, 0, S, S), px = picture.data, k = lift(px);
  if (k < 1.05) return;
  for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) px[i + c] *= k;
  ctx.putImageData(picture, 0, 0);
}

/** The person's mask over the square, or null when it's not worth using. */
function cutOut({ image, square, box }: Shot, cutter: (c: HTMLCanvasElement) => Float32Array): Float32Array | null {
  const canvas = canvasOf(S, S), ctx = canvas.getContext('2d', { willReadFrequently: true })!, k = S / square.w;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, -square.x * k, -square.y * k, image.width * k, image.height * k);
  const mask = cutter(canvas);
  // The AI sees things in the empty part past the photo's edge.
  for (let i = 0; i < mask.length; i++) {
    const x = (i % S) / k + square.x, y = Math.floor(i / S) / k + square.y;
    if (x < 0 || y < 0 || x >= image.width - 1 / k || y >= image.height - 1 / k) mask[i] = 0;
  }
  const at = { x: (box.x - square.x) * k, y: (box.y - square.y) * k, w: box.w * k, h: box.h * k };
  const them = onlyThem(mask, S, S, at);
  return isClean(measure(them, S, at)) ? them : null;
}

/** Draws the cut-out person with their feet, or knees, at `bottom`. Gives where their head starts. */
function drawPerson(ctx: CanvasRenderingContext2D, shot: Shot, mask: Float32Array, bottom: number): number {
  const b = boundsOf(mask, S);
  const standing = b.h > b.w * 1.5;
  const shown = standing ? b.h * SHOWS : b.h;
  const scale = Math.min((S - PAD * 2) / b.w, TALL / shown);
  const h = Math.min(TALL, b.h * scale), left = S / 2 - (b.x + b.w / 2) * scale, top = bottom - h - b.y * scale;
  // A little crisper than the AI's own edge, and without its faint halo.
  const cover = canvasOf(S, S), cc = cover.getContext('2d')!, px = new ImageData(S, S);
  for (let i = 0; i < mask.length; i++) {
    const t = Math.min(1, Math.max(0, (mask[i] - 0.4) / 0.35));
    px.data[i * 4 + 3] = t * t * (3 - 2 * t) * 255;
  }
  cc.putImageData(px, 0, 0);
  const layer = canvasOf(S, S), lc = layer.getContext('2d')!;
  lc.imageSmoothingQuality = 'high';
  lc.drawImage(cover, left, top, S * scale, S * scale);
  lc.globalCompositeOperation = 'source-in';
  const { image, square } = shot, k = (S / square.w) * scale;
  lc.drawImage(image, left - square.x * k, top - square.y * k, image.width * k, image.height * k);
  lc.clearRect(0, bottom, S, S - bottom);
  ctx.drawImage(layer, 0, 0);
  return bottom - h;
}

/** Draws the photo in a frame down to `bottom`, the person's top half in the middle. */
function drawPhoto(ctx: CanvasRenderingContext2D, { image, box }: Shot, bottom: number): number {
  const w = 400, h = TALL - 10;
  const tall = Math.min(image.height, Math.max(box.h * 0.8, (box.w * 1.1 * h) / w)), wide = Math.min(image.width, (tall * w) / h);
  const clamp = (v: number, high: number) => Math.min(high, Math.max(0, v));
  const x = clamp(box.x + box.w / 2 - wide / 2, image.width - wide), y = clamp(box.y - tall * 0.08, image.height - tall);
  // As much of the photo as fills the frame.
  const part = Math.min(wide / w, tall / h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, x + (wide - w * part) / 2, y, w * part, h * part, S / 2 - w / 2, bottom - h, w, h);
  return bottom - h;
}

/** A flat plate with a dark edge: the clip's, without its shadow. */
function plate(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, edge = 5) {
  ctx.fillStyle = C.ink;
  ctx.fillRect(x - w / 2 - edge, y - h / 2 - edge, w + edge * 2, h + edge * 2);
  ctx.fillStyle = color;
  ctx.fillRect(x - w / 2, y - h / 2, w, h);
}

function widthOf(ctx: CanvasRenderingContext2D, text: string, font: string, size: number): number {
  ctx.font = `${size}px ${font}`;
  return ctx.measureText(text).width;
}

/** The stamp over `y`, and under it who it was and how. */
function drawWords(ctx: CanvasRenderingContext2D, y: number, name: string, caption: string) {
  const wide = Math.min(420, Math.max(widthOf(ctx, name, PIXEL, 24), widthOf(ctx, caption, TERM, 34), 200)) + 36;
  plate(ctx, S / 2, y + 73, wide, 72, C.bg);
  words(ctx, name, PIXEL, 24, S / 2, y + 74, 420, C.lime);
  words(ctx, caption, TERM, 34, S / 2, y + 102, 420, C.paper);
  ctx.save();
  ctx.translate(S / 2, y);
  ctx.rotate(-0.05);
  plate(ctx, 0, 0, 444, 72, C.red);
  words(ctx, 'ELIMINATED', PIXEL, 41, 3, 22, 418, C.ink);
  ctx.restore();
}

/** `caption` goes under their name. Without one it says how it was done. */
export async function makeSticker(kill: KillFacts, portrait: Portrait, caption: string, onProgress: (done: number) => void): Promise<Sticker> {
  const [shot, cutter] = await Promise.all([open(portrait), loadCutter(onProgress), loadFonts()]);
  const mask = cutOut(shot, cutter);

  const layer = canvasOf(S, S), ctx = layer.getContext('2d', { willReadFrequently: true })!;
  const stampY = PAD + TALL + 34, bottom = stampY + COVERED;
  const top = mask ? drawPerson(ctx, shot, mask, bottom) : drawPhoto(ctx, shot, bottom);
  brighten(ctx);
  drawWords(ctx, stampY, kill.target.toUpperCase(), caption || killLine(kill));
  shot.image.close();

  // Someone short leaves space at the top: then all of it moves up, into the middle.
  const up = Math.round((top - PAD) / 2);
  const sheet = canvasOf(S, S), sc = sheet.getContext('2d')!;
  const middle = canvasOf(S, S), mc = middle.getContext('2d', { willReadFrequently: true })!;
  mc.drawImage(layer, 0, -up);
  const px = mc.getImageData(0, 0, S, S).data;
  sc.putImageData(new ImageData(dieCut((i) => px[i * 4 + 3], S, S, RIM, LINE, [5, 4, 15]), S, S), 0, 0);
  sc.drawImage(middle, 0, 0);
  const blob = await new Promise<Blob | null>((done) => sheet.toBlob(done, 'image/png'));
  if (!blob) throw new Error('The sticker could not be saved');
  return { file: new File([blob], `${FILE_NAME}-sticker.png`, { type: 'image/png' }), cut: !!mask };
}
