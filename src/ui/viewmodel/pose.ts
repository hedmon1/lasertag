// How the gun moves. The pose is worked out from the time and what has happened, never stepped
// from frame to frame, so any moment can be drawn again.
import type { Gun, GunId } from '../../game/guns.ts';

export interface GunEvents {
  /** When the last round left, and when the reload began (ms); -Infinity for never. */
  shotAt: number;
  reloadAt: number;
  /** Out of rounds: a slide stays locked back. */
  empty: boolean;
}

export interface Pose {
  /** Pushed back towards you, and lifted, in gun units. */
  back: number;
  lift: number;
  /** Muzzle up, and tipped over to the left, in radians. */
  climb: number;
  tip: number;
  /** The slide, bolt, pump or hammer: 0 forward, 1 all the way back. */
  action: number;
  flash: boolean;
  /** How long the spent casing has been in the air (s), or null. */
  casing: number | null;
}

/** How hard each gun kicks (back, degrees of climb, ms) and how big its flash is. */
export const FEEL: Record<GunId, { back: number; climb: number; ms: number; flash: number }> = {
  blip: { back: 0.09, climb: 6, ms: 220, flash: 0.8 },
  stinger: { back: 0.05, climb: 2.5, ms: 100, flash: 0.65 },
  triplet: { back: 0.06, climb: 3, ms: 150, flash: 0.85 },
  thumper: { back: 0.13, climb: 12, ms: 320, flash: 1 },
  boomstick: { back: 0.17, climb: 11, ms: 360, flash: 1.3 },
  longshot: { back: 0.17, climb: 8, ms: 380, flash: 1.15 },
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

export function poseAt(g: Gun, now: number, e: GunEvents): Pose {
  const feel = FEEL[g.id];
  const [wait, cycle] = CYCLE[g.sound.action];
  const shot = now - e.shotAt;
  const reload = (now - e.reloadAt) / g.reloadMs;
  const reloading = reload >= 0 && reload < 1;

  const kick = shot >= 0 && !reloading ? track(shot / feel.ms, [[0, 0], [0.2, 1], [1, 0]]) : 0;
  const locked = e.empty && g.sound.action === 'slide' ? 1 : 0;
  // The gun drops and tips for the magazine swap, then comes back up to work the action.
  const down = reloading ? track(reload, [[0, 0], [0.14, 1], [0.6, 1], [0.7, 0.28], [0.84, 0.28], [1, 0]]) : 0;
  const action = reloading
    ? track(reload, [[0, locked], [0.64, locked], [0.7, 1], [0.78, 1], [0.8, 0]])
    : Math.max(track((shot - wait) / cycle, [[0, 0], [0.4, 1], [1, 0]]), locked);
  const casing = shot - wait;
  return {
    back: feel.back * kick,
    lift: 0.02 * kick - 0.75 * down,
    climb: ((feel.climb * kick + 26 * down) * Math.PI) / 180,
    tip: 0.5 * down,
    action,
    flash: shot >= 0 && shot < FLASH_MS,
    casing: g.sound.casing && casing >= 0 && casing < CASING_MS ? casing / 1000 : null,
  };
}

/** When everything set off so far has come to rest, so drawing can stop. */
export function restsAt(g: Gun, e: GunEvents): number {
  const [wait, cycle] = CYCLE[g.sound.action];
  return Math.max(e.shotAt + Math.max(FEEL[g.id].ms, wait + cycle, wait + CASING_MS), e.reloadAt + g.reloadMs);
}

/** Standing still: with reduced motion this is the only pose. */
export const REST: Pose = { back: 0, lift: 0, climb: 0, tip: 0, action: 0, flash: false, casing: null };
