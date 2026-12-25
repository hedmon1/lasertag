// The gun in your hands: the equipped gun in 3D, low on the right and pointing into the scene
// (ui/viewmodel). It comes up from below, kicks with each shot, dips for a reload, drops out of
// view for the scope and sways as you turn. This keeps the list of what happened; pose.ts works
// out the gun from it.
import { useEffect, useRef, useState } from 'react';
import { gun as gunById, type GunId } from '../game/guns.ts';
import { watchTurns } from './viewmodel/motion.ts';
import { FEEL, forget, poseAt, restsAt, type GunEvent } from './viewmodel/pose.ts';
import type { ViewModel } from './viewmodel/viewmodel.ts';

interface Props {
  gun: GunId;
  /** In your hands: the game is on and you're up. Otherwise it's out of view. */
  held: boolean;
  /** Looking through the scope, which takes the gun out of view. */
  scoped: boolean;
  /** Goes up by one per shot; each change plays the shot. */
  shots: number;
  reloading: boolean;
  /** Out of ammo: a slide stays locked back. */
  empty: boolean;
  /** Filled in with everything that happens to the gun, for the replay. */
  log?: GunLog;
}

/** What happened to the gun lately, oldest first. */
export interface GunLog {
  events: GunEvent[];
}

interface Tracer {
  key: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** A shotgun throws a fan of pellets; everything else one round. */
export const SPREAD: Partial<Record<GunId, [number, number][]>> = { boomstick: [[0, 0], [-16, 10], [14, -12]] };

/** Sharper than this costs battery and can't be seen. */
const MAX_RATIO = 2;
/** While the gun only breathes and sways it's drawn 30 times a second, as often as the camera
 *  picture behind it changes. A little under, so it takes every second frame of 60. */
const CALM_MS = 28;
/** What happened is kept this long, and tidied up once the list gets this full. */
const KEEP_MS = 6000;
const FULL = 900;

/** Keeps the list of what happened to the gun, and draws it for as long as it's in view. */
class Stage {
  readonly model: ViewModel;
  readonly log: GunLog;
  private canvas: HTMLCanvasElement;
  private box: HTMLElement;
  private raf = 0;
  private drawnAt = -Infinity;
  private restsAt = -Infinity;
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private watch: ResizeObserver;
  private unwatchTurns: () => void = () => {};

  constructor(model: ViewModel, canvas: HTMLCanvasElement, box: HTMLElement, log: GunLog) {
    this.model = model;
    this.log = log;
    this.canvas = canvas;
    this.box = box;
    this.watch = new ResizeObserver(() => this.fit());
    this.watch.observe(canvas);
    // A phone can take the graphics memory back while the page is in the background.
    canvas.addEventListener('webglcontextrestored', this.draw);
    if (!this.still) this.unwatchTurns = watchTurns((left, up) => this.add({ kind: 'turn', at: performance.now(), left, up }));
    this.fit();
  }

  private fit() {
    const { canvas, box } = this;
    const screen = box.offsetParent;
    if (!screen || !canvas.clientWidth || !canvas.clientHeight) return;
    this.model.resize(
      { x: box.offsetLeft, y: box.offsetTop, w: canvas.clientWidth, h: canvas.clientHeight },
      { w: screen.clientWidth, h: screen.clientHeight },
      box.offsetTop + box.offsetHeight,
      Math.min(MAX_RATIO, devicePixelRatio),
    );
    this.draw();
  }

  /** A different gun, not in your hands yet. */
  take(id: GunId) {
    this.model.setGun(id);
    this.log.events = [];
  }

  /** Brings the gun up or puts it away, or looks through the scope or stops. */
  set(kind: 'hold' | 'scope', on: boolean) {
    const was = this.log.events.findLast((e) => e.kind === kind) as { on: boolean } | undefined;
    if ((was?.on ?? false) !== on) this.add({ kind, at: performance.now(), on });
  }

  add(e: GunEvent) {
    const { log } = this;
    if (log.events.length >= FULL) log.events = forget(log.events, e.at - KEEP_MS);
    log.events.push(e);
    const { id } = this.model;
    if (e.kind === 'turn' || !id) return;
    this.restsAt = restsAt(gunById(id), log.events);
    if (this.still) this.draw();
    else if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  /** Runs while there's a gun to see. */
  private frame = () => {
    const now = performance.now();
    let hidden = false;
    if (now < this.restsAt || now - this.drawnAt >= CALM_MS) hidden = this.draw();
    this.raf = hidden && now >= this.restsAt ? 0 : requestAnimationFrame(this.frame);
  };

  /** Draws the gun as it is right now. True if it's out of view. */
  draw = (): boolean => {
    const { id } = this.model;
    if (!id) return true;
    this.drawnAt = performance.now();
    const pose = poseAt(gunById(id), this.drawnAt, this.log.events, this.still);
    this.model.draw(pose);
    return pose.hidden;
  };

  /** In your hands, with nothing left to play out. */
  get ready(): boolean {
    const { id } = this.model;
    return !!id && performance.now() >= this.restsAt && !poseAt(gunById(id), performance.now(), this.log.events, this.still).hidden;
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.watch.disconnect();
    this.unwatchTurns();
    this.canvas.removeEventListener('webglcontextrestored', this.draw);
    this.model.dispose();
  }
}

export function Gun({ gun: id, held, scoped, shots, reloading, empty, log }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [tracers, setTracers] = useState<Tracer[]>([]);
  const [kick, setKick] = useState(false);
  const logged = useRef(log);

  // The 3D code loads during the countdown. If it can't run here, the game plays on without a gun.
  useEffect(() => {
    let made: Stage | null = null;
    let gone = false;
    import('./viewmodel/viewmodel.ts')
      .then(({ ViewModel }) => {
        if (gone || !canvas.current || !box.current) return;
        made = new Stage(new ViewModel(canvas.current), canvas.current, box.current, logged.current ?? { events: [] });
        // Dev builds expose the gun for the E2E test.
        if (import.meta.env.DEV) (window as unknown as { __ltGun?: Stage }).__ltGun = made;
        setStage(made);
      })
      .catch((e) => console.warn('The 3D gun could not start', e));
    return () => {
      gone = true;
      made?.stop();
    };
  }, []);

  // In this order: a new gun starts out of view, then everything after says what happens to it.
  useEffect(() => stage?.take(id), [stage, id]);
  useEffect(() => stage?.set('hold', held), [stage, id, held]);
  useEffect(() => stage?.set('scope', scoped), [stage, id, scoped]);
  useEffect(() => {
    if (reloading) stage?.add({ kind: 'reload', at: performance.now() });
  }, [stage, id, reloading]);

  useEffect(() => {
    if (!shots) return;
    const cx = innerWidth / 2, cy = innerHeight / 2;
    const [x1, y1] = stage?.model.muzzle() ?? [innerWidth * 0.6, innerHeight * 0.75];
    setTracers((SPREAD[id] ?? [[0, 0]]).map(([dx, dy], i) => ({ key: shots * 10 + i, x1, y1, x2: cx + dx, y2: cy + dy })));
    setKick(true);
    stage?.add({ kind: 'shot', at: performance.now(), last: empty });
    const t1 = setTimeout(() => setTracers([]), 200);
    const t2 = setTimeout(() => setKick(false), FEEL[id].ms);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [shots, id]);

  return (
    <>
      {tracers.length > 0 && (
        <svg className="tracer-layer" aria-hidden>
          {tracers.map((t) => (
            <line key={t.key} className="tracer" x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} pathLength={100} />
          ))}
        </svg>
      )}
      <div ref={box} className="gun" aria-hidden data-testid="gun" data-gun={id} data-shots={shots}>
        <canvas ref={canvas} className={`gun-body${kick ? ' kick' : ''}`} />
      </div>
    </>
  );
}
