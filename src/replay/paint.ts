// Draws what goes over the camera in a clip: the crosshair, the tracer, the hit marker and the
// blast as they looked in the match, then the clip's own words. Pixel style, like the game: square
// ends, flat colours and black outlines. Everything is a plain function of the time.
import { BRAND } from '../ui/brand.ts';
import { ARMS, CORNERS, CROWN, X } from '../ui/hud.tsx';
import { FRAG } from '../ui/throwables.tsx';
import type { AimLock } from '../game/personHit.ts';
import { CLIP, type Zoom } from './timeline.ts';

const { width: W, height: H } = CLIP;
/** One of the phone's pixels, in the clip's: the clip is a 390 px wide phone, drawn bigger. */
export const PX = W / 390;

export const C = { bg: '#0b0a1f', ink: '#05040f', paper: '#f6f3ff', muted: '#c7c3ec', lime: '#c6ff3a', cyan: '#26e0ff', yellow: '#ffd23e', red: '#ff4d4d', orange: '#ff9a2e', shade: 'rgba(11, 10, 31, 0.86)' };
export const PIXEL = '"Press Start 2P", monospace';
export const TERM = 'VT323, monospace';

type Ctx = CanvasRenderingContext2D;
type Point = [x: number, y: number];

/** The two fonts have to be there before anything is drawn. */
export function loadFonts(): Promise<unknown> {
  return Promise.all([document.fonts.load(`40px ${PIXEL}`), document.fonts.load(`40px ${TERM}`)]);
}

/** Where a point of the picture (0 to 1) is in the clip, with the camera pushed in this far. */
export function place(z: Zoom, x: number, y: number): Point {
  return [W / 2 + (x - z.x) * z.scale * W, H / 2 + (y - z.y) * z.scale * H];
}

/** Draws a camera picture, pushed in, a little see-through when it's blended over another. */
export function drawPicture(ctx: Ctx, picture: CanvasImageSource, z: Zoom, alpha = 1) {
  const [x, y] = place(z, 0, 0);
  ctx.globalAlpha = alpha;
  ctx.drawImage(picture, x, y, W * z.scale, H * z.scale);
  ctx.globalAlpha = 1;
}

const paths = new Map<string, Path2D>();
/** One of the game's marks (hud.tsx), `size` wide on its `grid`, centred on a point. */
function mark(ctx: Ctx, d: string, grid: number, [x, y]: Point, size: number, draw: (p: Path2D) => void) {
  let path = paths.get(d);
  if (!path) paths.set(d, (path = new Path2D(d)));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / grid, size / grid);
  ctx.translate(-grid / 2, -grid / 2);
  ctx.lineCap = 'square';
  draw(path);
  ctx.restore();
}
const outlined = (ctx: Ctx, color: string, thin: number, thick: number) => (p: Path2D) => {
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = thick;
  ctx.stroke(p);
  ctx.strokeStyle = color;
  ctx.lineWidth = thin;
  ctx.stroke(p);
};

export function drawCrosshair(ctx: Ctx, at: Point, lock: AimLock) {
  const color = lock === 'head' ? C.yellow : lock ? C.lime : C.paper;
  mark(ctx, lock ? ARMS + CORNERS : ARMS, 64, at, 64 * PX, outlined(ctx, color, 3, 7));
  const dot = 6 * PX;
  ctx.fillStyle = C.ink;
  ctx.fillRect(at[0] - dot, at[1] - dot, dot * 2, dot * 2);
  ctx.fillStyle = color;
  ctx.fillRect(at[0] - dot / 2, at[1] - dot / 2, dot, dot);
}

export const MARKER_MS = 260;
/** `ms` since the hit. In the clip it stays a little bigger than in the match, to be seen. */
export function drawHitMarker(ctx: Ctx, at: Point, ms: number, kill: boolean, head: boolean) {
  const t = ms / MARKER_MS;
  if (t < 0 || t >= 1) return;
  // Four steps, like the game's.
  const k = Math.floor(t * 4) / 4;
  const color = kill ? C.red : head ? C.yellow : C.paper;
  ctx.globalAlpha = 1 - k * k;
  mark(ctx, X, 44, at, 44 * PX * (0.9 + 0.8 * k), (p) => {
    outlined(ctx, color, 4, 8)(p);
    if (!head) return;
    const crown = new Path2D(CROWN);
    ctx.lineWidth = 2;
    ctx.strokeStyle = C.ink;
    ctx.stroke(crown);
    ctx.fillStyle = color;
    ctx.fill(crown);
  });
  ctx.globalAlpha = 1;
}

export const TRACER_MS = 120;
/** A round on its way from the muzzle, `ms` after the shot. */
export function drawTracer(ctx: Ctx, from: Point, to: Point, ms: number) {
  const t = ms / TRACER_MS;
  if (t < 0 || t >= 1) return;
  const head = Math.min(1, t * 1.15 + 0.1), tail = Math.max(0, head - 0.25);
  const along = (k: number): Point => [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
  ctx.lineCap = 'square';
  for (const [color, width] of [[C.ink, 9 * PX], [C.yellow, 4.5 * PX]] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width * (1 - 0.6 * head);
    ctx.beginPath();
    ctx.moveTo(...along(tail));
    ctx.lineTo(...along(head));
    ctx.stroke();
  }
}

/** The grenade on its way in, then sitting there blinking (`ms` since the throw). */
export function drawGrenade(ctx: Ctx, to: Point, ms: number, flightMs: number, fuseMs: number) {
  if (ms < 0 || ms >= fuseMs) return;
  const t = Math.min(1, ms / flightMs);
  const x = to[0] - 0.22 * W * (1 - t), y = to[1] + 0.3 * H * (1 - t) - 0.32 * H * t * (1 - t);
  if (t === 1 && Math.floor((ms - flightMs) / 120) % 2) return;
  const unit = (4 - 2.6 * t) * PX;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(t * 5 * Math.PI);
  for (const [bx, by, w, h, fill] of FRAG) {
    ctx.fillStyle = fill === 'currentColor' ? C.yellow : fill === 'var(--ink)' ? C.ink : fill;
    ctx.fillRect((bx - 5) * unit, (by - 6) * unit, w * unit, h * unit);
  }
  ctx.restore();
}

export const BLAST_MS = 700;
/** The grenade going off: blocks of fire thrown out from where it lay, burning down to smoke. */
export function drawBlast(ctx: Ctx, at: Point, ms: number) {
  const t = ms / BLAST_MS;
  if (t < 0 || t >= 1) return;
  const out = 1 - (1 - t) ** 3;
  for (let i = 0; i < 54; i++) {
    // The same spread every time it's drawn: two uneven steps that never line up.
    const turn = ((i * 0.7549) % 1) * 2 * Math.PI, far = 0.12 + 0.88 * ((i * 0.5698) % 1);
    const size = (1 - t) * (52 - 30 * far) * PX;
    const x = at[0] + Math.cos(turn) * far * out * 0.36 * W, y = at[1] + Math.sin(turn) * far * out * 0.36 * W - t * 30 * PX;
    const color = t < 0.18 ? C.paper : far < 0.5 - t * 0.4 ? C.yellow : far < 0.95 - t * 0.6 ? C.orange : t < 0.6 ? C.red : '#57506e';
    ctx.fillStyle = C.ink;
    ctx.fillRect(x - size / 2 - 3, y - size / 2 - 3, size + 6, size + 6);
    ctx.fillStyle = color;
    ctx.fillRect(x - size / 2, y - size / 2, size, size);
  }
}

/** Text no wider than `max`, middle on `x`, its baseline on `y`. */
export function words(ctx: Ctx, text: string, font: string, size: number, x: number, y: number, max: number, color: string, shadow = 0) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `${size}px ${font}`;
  const fitted = Math.floor(size * Math.min(1, max / ctx.measureText(text).width));
  ctx.font = `${fitted}px ${font}`;
  if (shadow) {
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 2;
    ctx.strokeStyle = ctx.fillStyle = C.ink;
    ctx.lineWidth = shadow * 1.6;
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x + shadow, y + shadow);
    ctx.strokeText(text, x + shadow, y + shadow);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  return ctx.measureText(text).width;
}

/** A flat plate with a black outline and a hard shadow, like the game's buttons. */
export function plate(ctx: Ctx, x: number, y: number, w: number, h: number, color: string, edge = 7) {
  ctx.fillStyle = C.ink;
  ctx.fillRect(x - w / 2 - edge + 8, y - h / 2 - edge + 8, w + edge * 2, h + edge * 2);
  ctx.fillRect(x - w / 2 - edge, y - h / 2 - edge, w + edge * 2, h + edge * 2);
  ctx.fillStyle = color;
  ctx.fillRect(x - w / 2, y - h / 2, w, h);
}

export const CALL_MS = 900;
/** DRAW in a duel, `ms` after the horn. */
export function drawCall(ctx: Ctx, ms: number) {
  if (ms < 0 || ms >= CALL_MS) return;
  const k = 1.5 - 0.5 * Math.min(1, ms / 90);
  words(ctx, 'DRAW', PIXEL, 104 * k, W / 2, 400, 640, C.lime, 9);
}

/** Over the kill that won the match, from the start of the clip (`s` seconds in). */
export function drawFinalBanner(ctx: Ctx, s: number) {
  const inn = Math.min(1, s / 0.3);
  const y = 150 - (1 - inn) ** 2 * 300;
  plate(ctx, W / 2, y, 470, 84, C.yellow);
  words(ctx, 'FINAL KILL', PIXEL, 42, W / 2 + 3, y + 23, 430, C.ink);
}

export interface Words {
  by: string;
  target: string;
  /** What it says about them, '' for nothing, and how it was done. */
  caption: string;
  how: string;
}

/** Stamped on the freeze frame, `s` seconds after it stopped. */
export function drawStamp(ctx: Ctx, s: number, w: Words) {
  if (s < 0) return;
  const land = Math.min(1, s / 0.13);
  const knock = s > 0.13 && s < 0.3 ? (Math.floor(s * 40) % 2 ? 5 : -5) : 0;
  // Low down, and dark only behind the words: the face is what people want to see.
  const shade = ctx.createLinearGradient(0, 500, 0, 760);
  shade.addColorStop(0, 'rgba(5, 4, 15, 0)');
  shade.addColorStop(1, 'rgba(5, 4, 15, 0.6)');
  ctx.globalAlpha = land;
  ctx.fillStyle = shade;
  ctx.fillRect(0, 500, W, H - 500);
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.translate(W / 2 + knock, 790);
  ctx.rotate(-0.07);
  const k = 2.4 - 1.4 * land;
  ctx.scale(k, k);
  ctx.globalAlpha = land;
  plate(ctx, 0, 0, 610, 108, C.red);
  words(ctx, 'ELIMINATED', PIXEL, 56, 4, 30, 570, C.ink);
  ctx.restore();
  if (s < 0.16) return;
  words(ctx, w.target.toUpperCase(), PIXEL, 50, W / 2, 692, 620, C.paper, 6);
  words(ctx, `BY ${w.by.toUpperCase()}`, PIXEL, 34, W / 2, 922, 620, C.lime, 5);
  if (s < 0.45) return;
  ctx.font = `50px ${TERM}`;
  const wide = Math.min(600, Math.max(ctx.measureText(w.caption || w.how).width, 200));
  plate(ctx, W / 2, w.caption ? 1014 : 994, wide + 44, w.caption ? 106 : 66, C.shade, 5);
  words(ctx, w.caption || w.how, TERM, 50, W / 2, 1010, 600, C.paper);
  if (w.caption) words(ctx, w.how, TERM, 38, W / 2, 1052, 600, C.muted);
}

/** The last second: the game's name and where to play it. */
export function drawCard(ctx: Ctx) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255, 61, 139, 0.28)';
  for (let i = 0; i < 9; i++) ctx.fillRect(0, 900 + i * i * 6, W, 3);
  for (let i = -8; i <= 8; i++) {
    ctx.beginPath();
    ctx.moveTo(W / 2 + i * 46 - 1, 900);
    ctx.lineTo(W / 2 + i * 46 + 1, 900);
    ctx.lineTo(W / 2 + i * 210 + 3, H);
    ctx.lineTo(W / 2 + i * 210 - 3, H);
    ctx.fill();
  }
  const [one, two] = BRAND.name;
  words(ctx, one.toUpperCase(), PIXEL, 92, W / 2, 500, 620, C.paper, 9);
  plate(ctx, W / 2, 610, 370, 150, C.lime, 9);
  words(ctx, two.toUpperCase(), PIXEL, 92, W / 2 + 6, 662, 330, C.ink);
  words(ctx, 'Play it in your browser', TERM, 52, W / 2, 800, 640, C.muted);
  words(ctx, BRAND.address, TERM, 50, W / 2, 856, 660, C.cyan);
}
