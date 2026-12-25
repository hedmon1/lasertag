// How the gun moves. Its pose is worked out from the time and a list of what has happened, never
// stepped from frame to frame: the springs are solved by formula. So any moment can be drawn
// again, at any speed.
import type { Gun, GunId } from '../../game/guns.ts';

/** Something that moves the gun. Times are performance.now(), in ms. */
export type GunEvent =
  /** Brought up from below, or put away. Until the first one it's away. */
  | { kind: 'hold'; at: number; on: boolean }
  /** Looking through the scope takes the gun out of view. */
  | { kind: 'scope'; at: number; on: boolean }
  /** `last` was the last round in the magazine: a slide stays locked back. */
  | { kind: 'shot'; at: number; last: boolean }
  | { kind: 'reload'; at: number }
  /** How far the phone turned since the one before, in radians. */
  | { kind: 'turn'; at: number; left: number; up: number };

export interface Pose {
  /** Moved right, up, and back towards you, in gun units. */
  right: number;
  lift: number;
  back: number;
  /** Turned about the hand, in radians: muzzle up, muzzle to the left, tipped over to the left. */
  climb: number;
  swing: number;
  tip: number;
  /** The slide, bolt, pump or hammer: 0 forward, 1 all the way back. */
  action: number;
  /** The muzzle flash, turned this far about the barrel, or null for none. */
  flash: number | null;
  /** The spent casings in the air: for how long (s), and which way each is thrown (-1 to 1). */
  casings: { t: number; side: number }[];
  /** Out of view, so there's nothing to draw. */
  hidden: boolean;
}

/** How hard each gun kicks (back, degrees of climb), how long until it's steady again (ms), and
 *  how big its flash is. An automatic is hit again before it's steady, so its kicks build up. */
export const FEEL: Record<GunId, { back: number; climb: number; ms: number; flash: number }> = {
  blip: { back: 0.09, climb: 6, ms: 240, flash: 0.8 },
  stinger: { back: 0.05, climb: 2.5, ms: 240, flash: 0.65 },
  triplet: { back: 0.06, climb: 3, ms: 190, flash: 0.85 },
  thumper: { back: 0.13, climb: 12, ms: 360, flash: 1 },
  boomstick: { back: 0.17, climb: 11, ms: 400, flash: 1.3 },
  longshot: { back: 0.17, climb: 8, ms: 420, flash: 1.15 },
};

/** When the action cycles after the shot (ms after it, and how long it takes). */
const CYCLE: Record<Gun['sound']['action'], [number, number]> = {
  slide: [0, 130],
  hammer: [0, 200],
  pump: [330, 380],
  bolt: [420, 560],
};
const FLASH_MS = 55;
const CASING_MS = 460;
/** The most casings in the air at once (Triplet's three rounds, twice over). */
export const MAX_CASINGS = 6;

/** Out of view: dropped this far with the muzzle turned down. */
const AWAY = { drop: 2.2, down: 1.1 };
/** How stiff the arm is: bringing the gun up, putting it away, and following the phone round. */
const RAISE = 14;
const LOWER = 24;
const FOLLOW = 10;
/** Each of those springs is as good as still after this many ms. */
const stillAfter = (stiffness: number) => 8000 / stiffness;
/** How far the gun falls behind a fast turn: shifted (units) and turned (radians) at the most. */
export const SWAY = { shift: 0.03, turn: 0.035 };
/** Falling this far behind (radians) is most of the way to the most. */
const SWAY_AT = 0.2;
/** Breathing: up and down, and side to side at half the speed. It only ever drifts down and to the
 *  right of where the gun rests, so it never brings it nearer the crosshair. */
export const BOB = { lift: 0.011, right: 0.008, ms: 3600 };

/** A spring let go 1 away from where it rests, `t` seconds ago: 1, then 0 with a small overshoot. */
function settle(t: number, stiffness: number): number {
  const z = 0.8, d = 0.6; // damping, and sqrt(1 - z * z)
  return Math.exp(-z * stiffness * t) * (Math.cos(d * stiffness * t) + (z / d) * Math.sin(d * stiffness * t));
}

/** A resting spring that was knocked `ms` ago: out to 1, back past 0 a little, and steady by `steady` ms. */
function knock(ms: number, steady: number): number {
  const w = (6.5 / steady) * ms;
  return (Math.exp(-0.6 * w) * Math.sin(0.8 * w)) / 0.399;
}
/** A knock is really over after this many times `steady`. */
const KNOCK_OVER = 1.6;
/** The muzzle climbs a little after the gun kicks back. */
const CLIMB_LATER = 1.35;

const smooth = (t: number) => t * t * (3 - 2 * t);
/** Straight lines between [time, value] points, eased at both ends of each. */
function track(t: number, keys: [number, number][]): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t0, v0] = keys[i - 1], [t1, v1] = keys[i];
    if (t < t1) return v0 + (v1 - v0) * smooth((t - t0) / (t1 - t0));
  }
  return keys.at(-1)![1];
}

/** Each shot goes a little its own way, and the same way whenever it's drawn again: -1 to 1. */
function sideOf(at: number): number {
  const s = Math.sin(at * 12.9898) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

/**
 * The gun at the time `now`, given everything that has happened to it, oldest first.
 * `still` is for reduced motion: the gun is there or it isn't, and nothing moves.
 */
export function poseAt(g: Gun, now: number, events: readonly GunEvent[], still = false): Pose {
  const feel = FEEL[g.id];
  const [wait, cycle] = CYCLE[g.sound.action];
  let held = 0, scoped = 0; // where each is heading, 0 or 1...
  let holdLeft = 0, scopeLeft = 0; // ...and how far each still has to go
  let kick = 0, climb = 0, side = 0, cycled = 0;
  let locked = false, reloadAt = -Infinity;
  let left = 0, up = 0;
  let flash: number | null = null;
  const casings: Pose['casings'] = [];

  for (const e of events) {
    const ms = now - e.at;
    if (ms < 0) break;
    switch (e.kind) {
      case 'hold':
        held = e.on ? 1 : 0;
        holdLeft += (e.on ? 1 : -1) * settle(ms / 1000, e.on ? RAISE : LOWER);
        // Every time it comes up, it's loaded.
        if (e.on) locked = false;
        break;
      case 'scope':
        scoped = e.on ? 1 : 0;
        scopeLeft += (e.on ? 1 : -1) * settle(ms / 1000, LOWER);
        break;
      case 'shot': {
        locked = e.last && g.sound.action === 'slide';
        // It fired, so any reload before it is long done.
        reloadAt = -Infinity;
        const way = sideOf(e.at);
        if (ms < feel.ms * CLIMB_LATER * KNOCK_OVER) {
          const late = knock(ms, feel.ms * CLIMB_LATER);
          if (ms < feel.ms * KNOCK_OVER) kick += knock(ms, feel.ms);
          climb += late;
          side += way * late;
        }
        cycled = Math.max(cycled, track((ms - wait) / cycle, [[0, 0], [0.4, 1], [1, 0]]));
        if (ms < FLASH_MS) flash = way * 0.6;
        const t = ms - wait;
        if (g.sound.casing && t >= 0 && t < CASING_MS) casings.push({ t: t / 1000, side: way });
        break;
      }
      case 'reload':
        reloadAt = e.at;
        if (ms >= g.reloadMs) locked = false;
        break;
      case 'turn':
        if (ms < stillAfter(FOLLOW)) {
          const behind = settle(ms / 1000, FOLLOW);
          left += e.left * behind;
          up += e.up * behind;
        }
    }
  }

  // 0 in your hands, 1 out of view.
  const low = 1 - (held - holdLeft) * (1 - (scoped - scopeLeft));
  if (still) return { ...REST, hidden: held === 0 || scoped === 1 };

  // The gun drops and tips for the magazine swap, then comes back up to work the action.
  const reload = (now - reloadAt) / g.reloadMs;
  const reloading = reload >= 0 && reload < 1;
  const lock = locked ? 1 : 0;
  const down = reloading ? track(reload, [[0, 0], [0.14, 1], [0.6, 1], [0.7, 0.28], [0.84, 0.28], [1, 0]]) : 0;
  const swap = reloading ? track(reload, [[0, lock], [0.64, lock], [0.7, 1], [0.78, 1], [0.8, 0]]) : lock;

  // Turning the phone leaves the gun behind for a moment. However fast, it only goes so far.
  const swayLeft = Math.tanh(left / SWAY_AT), swayUp = Math.tanh(up / SWAY_AT);
  const breath = (now / BOB.ms) * 2 * Math.PI;
  const radians = (feel.climb * Math.PI) / 180;
  return {
    right: SWAY.shift * swayLeft + BOB.right * (1 + Math.sin(breath / 2)),
    lift: 0.02 * kick - 0.75 * down - AWAY.drop * low - SWAY.shift * swayUp - BOB.lift * (1 - Math.sin(breath)),
    back: feel.back * kick,
    climb: radians * climb + 0.45 * down - AWAY.down * low - SWAY.turn * swayUp,
    swing: 0.25 * radians * side - SWAY.turn * swayLeft,
    tip: 0.5 * down + 0.3 * radians * side,
    action: Math.max(cycled, swap),
    flash,
    casings: casings.slice(-MAX_CASINGS),
    hidden: low > 0.98,
  };
}

/** In your hands with nothing going on. */
export const REST: Pose = { right: 0, lift: 0, back: 0, climb: 0, swing: 0, tip: 0, action: 0, flash: null, casings: [], hidden: false };

/** When everything set off so far has played out, leaving only the breathing and the sway. */
export function restsAt(g: Gun, events: readonly GunEvent[]): number {
  const [wait, cycle] = CYCLE[g.sound.action];
  const lasts: Record<GunEvent['kind'], number> = {
    hold: stillAfter(RAISE),
    scope: stillAfter(LOWER),
    shot: Math.max(FEEL[g.id].ms * CLIMB_LATER * KNOCK_OVER, wait + cycle, wait + CASING_MS),
    reload: g.reloadMs,
    turn: -Infinity,
  };
  return Math.max(-Infinity, ...events.map((e) => e.at + lasts[e.kind]));
}

/**
 * Drops what can't be seen from the time `since` onwards. The newest of each kind stays, however
 * old: it says whether the gun is up, scoped, or out of rounds.
 */
export function forget(events: readonly GunEvent[], since: number): GunEvent[] {
  const newest = new Map(events.map((e) => [e.kind, e]));
  return events.filter((e) => e.at >= since || (e.kind !== 'turn' && newest.get(e.kind) === e));
}
