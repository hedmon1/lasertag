// One moment of a kill, drawn: the camera's picture, with the gun and everything else the game had
// over it. The clip that gets saved (compose.ts) and the killcam after a kill (ui/Killcam.tsx) both
// draw with this, so they look the same.
import { GRENADE } from '../game/grenade.ts';
import { gun as gunById } from '../game/guns.ts';
import { SPREAD } from '../ui/Gun.tsx';
import { poseAt } from '../ui/viewmodel/pose.ts';
import { ViewModel } from '../ui/viewmodel/viewmodel.ts';
import type { Moment } from './film.ts';
import { LANDS_MS, killLine, type Kill } from './kill.ts';
import { BLAST_MS, MARKER_MS, PX, TRACER_MS, drawBlast, drawCall, drawCard, drawCrosshair, drawFinalBanner, drawGrenade, drawHitMarker, drawPicture, drawStamp, drawTracer, place, type Words } from './paint.ts';
import { CLIP, closeUpAt, matchTimeAt, speedAt, zoomAt, type Timeline, type Zoom } from './timeline.ts';

const { width: W, height: H } = CLIP;

export interface SceneOptions {
  /** The kill that won the match. */
  final: boolean;
  caption: string;
}

export interface Look {
  /** Close on them, without the gun: the second time a shot is shown. */
  close?: boolean;
  /** How much slower than the clip it plays. */
  speed?: number;
}

export class KillScene {
  private kill: Kill;
  private tl: Timeline;
  private o: SceneOptions;
  private words: Words;
  private horn: number | undefined;
  private canvas = document.createElement('canvas');
  // If a phone can't draw the gun, the clip goes without it, like the game does.
  private gun: ViewModel | null = null;

  constructor(kill: Kill, tl: Timeline, o: SceneOptions) {
    this.kill = kill;
    this.tl = tl;
    this.o = o;
    this.words = { by: kill.by, target: kill.target, caption: o.caption, how: killLine(kill, o.caption) };
    this.horn = kill.sounds.find((s) => s.name === 'horn')?.at;
    try {
      const gun = new ViewModel(this.canvas), screen = { w: W / PX, h: H / PX };
      gun.setGun(kill.gun);
      gun.resize({ x: 0, y: 0, ...screen }, screen, screen.h, PX);
      this.gun = gun;
    } catch {
      /* no 3D here */
    }
  }

  /** Draws `t` seconds into the clip. `seen` is what the camera saw then (Film.at). */
  draw(ctx: CanvasRenderingContext2D, t: number, seen: Moment, { close = false, speed = 1 }: Look = {}) {
    const { kill, tl, gun, horn } = this;
    const now = matchTimeAt(tl, t), z = close ? closeUpAt(tl, t, kill.area) : zoomAt(tl, t, kill.area);
    // The camera took 30 pictures a second. In slow motion the ones between are blended.
    const slow = speedAt(tl, t) * speed < 0.6, { before, after, part } = seen;
    drawPicture(ctx, !slow && part > 0.5 && after ? after : before, z);
    if (slow && after && part > 0) drawPicture(ctx, after, z, part);
    let muzzle: [number, number] = [W * 0.6, H * 0.8];
    if (gun && !close) {
      gun.draw(poseAt(gunById(kill.gun), now, kill.gunEvents));
      const [mx, my] = gun.muzzle();
      muzzle = [mx * PX, my * PX];
    }
    this.over(ctx, t, now, z, muzzle, close);
    if (gun && !close) ctx.drawImage(this.canvas, 0, 0, W, H);
    if (horn !== undefined && t < tl.freezeAt) drawCall(ctx, now - horn);
    drawStamp(ctx, t - tl.freezeAt, this.words);
    if (this.o.final) drawFinalBanner(ctx, t);
  }

  /** The end card has no picture under it. */
  card(ctx: CanvasRenderingContext2D) {
    drawCard(ctx);
  }

  close() {
    this.gun?.dispose();
    this.gun = null;
  }

  /** What the match had over the camera, under the gun. */
  private over(ctx: CanvasRenderingContext2D, t: number, now: number, z: Zoom, muzzle: [number, number], close: boolean) {
    const { kill, tl } = this;
    const aim = place(z, 0.5, 0.5);
    const target = kill.via === 'grenade' ? place(z, kill.area.x + kill.area.w / 2, kill.area.y + kill.area.h / 2) : aim;
    if (!close) {
      for (const e of kill.gunEvents) {
        if (e.kind !== 'shot' || now < e.at || now - e.at >= TRACER_MS) continue;
        for (const [dx, dy] of SPREAD[kill.gun] ?? [[0, 0]]) drawTracer(ctx, muzzle, [aim[0] + dx * PX, aim[1] + dy * PX], now - e.at);
      }
      if (t < tl.freezeAt) drawCrosshair(ctx, aim, kill.aims.findLast((a) => a.at <= now)?.lock ?? false);
    }
    if (kill.via === 'grenade') {
      drawGrenade(ctx, target, now - (kill.at - GRENADE.fuseMs), GRENADE.flightMs, GRENADE.fuseMs);
      if (now - kill.at < BLAST_MS) drawBlast(ctx, target, now - kill.at);
    }
    for (const h of kill.hits) if (h.at < kill.at - 1) drawHitMarker(ctx, aim, now - h.at - LANDS_MS, false, h.head);
    // The one that did it stays longer: it's what the slow motion is for.
    drawHitMarker(ctx, aim, ((now - kill.at - LANDS_MS) * MARKER_MS) / 420, true, kill.head);
  }
}
