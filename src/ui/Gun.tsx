// The gun in your hands: the equipped gun in 3D, low on the right and pointing into the scene
// (ui/viewmodel). Each shot kicks it back, works its action, flashes the muzzle, throws a casing
// and sends a tracer into the crosshair. A reload dips it for the magazine swap.
import { useEffect, useRef, useState } from 'react';
import { gun as gunById, type GunId } from '../game/guns.ts';
import { FEEL, REST, poseAt, restsAt, type GunEvents } from './viewmodel/pose.ts';
import type { ViewModel } from './viewmodel/viewmodel.ts';

interface Props {
  gun: GunId;
  /** Goes up by one per shot; each change plays the shot. */
  shots: number;
  reloading: boolean;
  /** Out of ammo: a slide stays locked back. */
  empty: boolean;
}

interface Tracer {
  key: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** A shotgun throws a fan of pellets; everything else one round. */
const SPREAD: Partial<Record<GunId, [number, number][]>> = { boomstick: [[0, 0], [-16, 10], [14, -12]] };

/** Sharper than this costs battery and can't be seen. */
const MAX_RATIO = 2;

/** Draws the gun while it moves and stops once it rests, so a still gun costs nothing. */
class Stage {
  readonly model: ViewModel;
  events: GunEvents = { shotAt: -Infinity, reloadAt: -Infinity, empty: false };
  private canvas: HTMLCanvasElement;
  private box: HTMLElement;
  private raf = 0;
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private watch: ResizeObserver;

  constructor(model: ViewModel, canvas: HTMLCanvasElement, box: HTMLElement) {
    this.model = model;
    this.canvas = canvas;
    this.box = box;
    this.watch = new ResizeObserver(() => this.fit());
    this.watch.observe(canvas);
    // A phone can take the graphics memory back while the page is in the background.
    canvas.addEventListener('webglcontextrestored', this.draw);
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

  draw = () => {
    const { id } = this.model;
    if (id) this.model.draw(this.still ? REST : poseAt(gunById(id), performance.now(), this.events));
  };

  /** Something happened: draw every frame until it has played out. */
  play() {
    cancelAnimationFrame(this.raf);
    const step = () => {
      this.draw();
      const { id } = this.model;
      if (id && !this.still && performance.now() < restsAt(gunById(id), this.events)) this.raf = requestAnimationFrame(step);
    };
    step();
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.watch.disconnect();
    this.canvas.removeEventListener('webglcontextrestored', this.draw);
    this.model.dispose();
  }
}

export function Gun({ gun: id, shots, reloading, empty }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [tracers, setTracers] = useState<Tracer[]>([]);
  const [kick, setKick] = useState(false);

  // The 3D code loads during the countdown. If it can't run here, the game plays on without a gun.
  useEffect(() => {
    let made: Stage | null = null;
    let gone = false;
    import('./viewmodel/viewmodel.ts')
      .then(({ ViewModel }) => {
        if (gone || !canvas.current || !box.current) return;
        made = new Stage(new ViewModel(canvas.current), canvas.current, box.current);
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

  useEffect(() => {
    if (!stage) return;
    stage.model.setGun(id);
    stage.events = { shotAt: -Infinity, reloadAt: -Infinity, empty: stage.events.empty };
    stage.draw();
  }, [stage, id]);

  useEffect(() => {
    if (!stage) return;
    stage.events.empty = empty;
    stage.events.reloadAt = reloading ? performance.now() : -Infinity;
    stage.play();
  }, [stage, reloading, empty]);

  useEffect(() => {
    if (!shots) return;
    const cx = innerWidth / 2, cy = innerHeight / 2;
    const [x1, y1] = stage?.model.muzzle() ?? [innerWidth * 0.6, innerHeight * 0.75];
    setTracers((SPREAD[id] ?? [[0, 0]]).map(([dx, dy], i) => ({ key: shots * 10 + i, x1, y1, x2: cx + dx, y2: cy + dy })));
    setKick(true);
    if (stage) {
      stage.events.shotAt = performance.now();
      stage.play();
    }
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
