// The picture a link shows in a chat, 1200x630: the game's own gun, crosshair and stamp over a
// drawn player. Drawn by scripts/build-preview.mjs in Chrome; the game never loads this.
import { BRAND } from '../src/ui/brand.ts';
import { C, PIXEL, TERM, drawCrosshair, drawTracer, loadFonts, plate, words } from '../src/replay/paint.ts';
import { gun as gunOf } from '../src/game/guns.ts';
import { poseAt } from '../src/ui/viewmodel/pose.ts';
import { ViewModel } from '../src/ui/viewmodel/viewmodel.ts';

const W = 1200, H = 630;
/** The middle of the crosshair, on their chest. */
const TARGET = { x: 770, y: 262 };

/** The home screen's player from the front, with a blaster of their own up beside their head. */
const PLAYER: [x: number, y: number, w: number, h: number, fill: string][] = [
  [-13, 34, 11, 40, '#2b2752'], [2, 34, 11, 40, '#3b3570'],
  [-17, -10, 34, 46, '#3b3570'], [-17, 22, 34, 6, C.cyan],
  [17, -8, 10, 30, '#2b2752'], [17, 20, 10, 9, '#d9a57c'],
  [-27, -22, 10, 26, '#2b2752'], [-28, -34, 12, 13, '#d9a57c'],
  [-26, -60, 8, 28, '#e9e6fb'], [-24, -66, 4, 7, '#2b2752'], [-25, -48, 6, 4, C.cyan],
  [-15, -44, 30, 32, C.cyan], [-10, -34, 20, 12, C.ink], [-6, -31, 4, 4, C.paper], [3, -31, 4, 4, C.paper],
];

async function draw(): Promise<void> {
  await loadFonts();
  const canvas = Object.assign(document.createElement('canvas'), { id: 'preview', width: W, height: H });
  document.body.replaceChildren(canvas);
  document.body.style.cssText = 'margin:0;overflow:hidden;background:#000';
  canvas.style.cssText = 'display:block';
  const ctx = canvas.getContext('2d', { alpha: false })!;

  ctx.fillStyle = '#07061a';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(246, 243, 255, 0.7)';
  for (let i = 0; i < 46; i++) ctx.fillRect(Math.round(((i * 0.7549) % 1) * W), Math.round(((i * 0.5698) % 1) * 380), 4, 4);
  const floor = 440;
  ctx.fillStyle = '#120f33';
  ctx.fillRect(0, floor, W, H - floor);
  ctx.strokeStyle = 'rgba(38, 224, 255, 0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i < 7; i++) {
    ctx.moveTo(0, floor + i * i * 6);
    ctx.lineTo(W, floor + i * i * 6);
  }
  for (let i = -14; i <= 14; i++) {
    ctx.moveTo(TARGET.x + i * 60, floor);
    ctx.lineTo(TARGET.x + i * 210, H);
  }
  ctx.stroke();

  const k = 3.4;
  for (const [pad, only] of [[5, true], [0, false]] as const) {
    for (const [x, y, w, h, fill] of PLAYER) {
      ctx.fillStyle = only ? C.ink : fill;
      ctx.fillRect(TARGET.x + x * k - pad, TARGET.y + y * k - pad, w * k + pad * 2, h * k + pad * 2);
    }
  }

  // The gun as it is on a phone held sideways, a moment after a shot.
  const at = 10_000, gun = gunOf('blip'), shot = at - 45;
  const gunCanvas = document.createElement('canvas'), model = new ViewModel(gunCanvas);
  const screen = { w: 780, h: 409.5 }, px = W / screen.w;
  model.setGun(gun.id);
  model.resize({ x: 0, y: 0, ...screen }, screen, screen.h, px);
  model.draw(poseAt(gun, at, [{ kind: 'hold', on: true, at: at - 5000 }, { kind: 'shot', last: false, at: shot }]));
  const muzzle = model.muzzle();
  ctx.save();
  // The game's crosshair is in the middle of the screen. Here it's on the player.
  ctx.translate(TARGET.x - W / 2 + 10, 0);
  drawTracer(ctx, [muzzle[0] * px, muzzle[1] * px], [W / 2 - 10, TARGET.y], 45);
  ctx.drawImage(gunCanvas, 0, 0, W, H);
  ctx.restore();
  drawCrosshair(ctx, [TARGET.x, TARGET.y], 'body');

  const [one, two] = BRAND.name, left = 350;
  words(ctx, one.toUpperCase(), PIXEL, 74, left, 164, 380, C.paper, 8);
  plate(ctx, left, 250, 300, 120, C.lime, 8);
  words(ctx, two.toUpperCase(), PIXEL, 74, left + 5, 292, 270, C.ink);
  const [first, ...rest] = BRAND.about.split('. ');
  words(ctx, first, TERM, 40, left, 368, 420, C.paper);
  words(ctx, rest.join('. ').replace(/\.$/, ''), TERM, 40, left, 408, 420, C.muted);
}

(window as unknown as { __preview: Promise<void> }).__preview = draw();
