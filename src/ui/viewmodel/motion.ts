// The phone's motion sensors, which make the gun sway as you turn. iPhones ask the player first,
// and only straight after a tap; other phones just have them. Without them the gun still moves,
// it just doesn't follow the phone.
import { load, save } from '../storage.ts';

type Rate = Pick<DeviceMotionEventRotationRate, 'alpha' | 'beta' | 'gamma'>;

const RADIANS = Math.PI / 180;
/** After a gap this long (s) the sensors were off, so nobody knows how far the phone turned. */
const GAP = 0.1;
/** The camera waits this long at most for an answer about motion. */
const ANSWER_MS = 15_000;

/**
 * How fast the view turns left and up (radians a second), whichever way the phone is held.
 * `alpha`, `beta` and `gamma` are the phone's own x, y and z axes: x to the right of the upright
 * phone, y to its top. `angle` is how far its screen has been turned (screen.orientation.angle).
 */
export function turnRate({ alpha, beta }: Rate, angle: number): { left: number; up: number } {
  const x = (alpha ?? 0) * RADIANS, y = (beta ?? 0) * RADIANS;
  const c = Math.cos(angle * RADIANS), s = Math.sin(angle * RADIANS);
  return { left: x * s + y * c, up: x * c - y * s };
}

/** Calls back with how far the phone has turned since the last time, in radians. */
export function watchTurns(onTurn: (left: number, up: number) => void): () => void {
  let last = -Infinity;
  const moved = (e: DeviceMotionEvent) => {
    const now = performance.now(), dt = (now - last) / 1000;
    last = now;
    if (!e.rotationRate || dt > GAP) return;
    // Older iPhones only have window.orientation.
    const { left, up } = turnRate(e.rotationRate, screen.orientation?.angle ?? (window.orientation as number | undefined) ?? 0);
    onTurn(left * dt, up * dt);
  };
  window.addEventListener('devicemotion', moved);
  return () => window.removeEventListener('devicemotion', moved);
}

let answer: Promise<unknown> = Promise.resolve();

/**
 * Asks for the motion sensors on phones that need it. Call it from a tap that leads to a game,
 * never during one. A "no" is remembered, so the question doesn't come back every visit.
 */
export function askForMotion() {
  const { requestPermission } = (window.DeviceMotionEvent ?? {}) as { requestPermission?: () => Promise<string> };
  if (!requestPermission || load('motion') === 'no' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  answer = requestPermission
    .call(DeviceMotionEvent)
    .then((said) => save('motion', said === 'denied' ? 'no' : 'yes'))
    .catch(() => {});
}

/** Resolves once that question has been answered, so the camera's own question can follow it. */
export function motionAnswered(): Promise<unknown> {
  return Promise.race([answer, new Promise((r) => setTimeout(r, ANSWER_MS))]);
}
