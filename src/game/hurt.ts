// The red screen when you are shot. A hit turns the whole view red at once, drops back within a
// moment so you can still aim, then fades. A heavy hit (a headshot, a grenade, a big gun) is
// stronger and lasts longer.
//
// Fast guns land up to ten hits a second. Blinking red that fast can trigger a seizure (the
// usual limit is three flashes a second), so a hit that follows closely holds the red where it
// is instead of flashing again.

export const HURT = {
  /** Each curve: full at the hit, `settle` after `settleMs`, gone after `totalMs`. */
  hit: { peak: 0.75, settle: 0.3, settleMs: 150, totalMs: 700 },
  heavy: { peak: 0.92, settle: 0.45, settleMs: 200, totalMs: 1100 },
  /** Losing this much health at once is a heavy hit, whatever did it. */
  heavyDamage: 40,
  /** The least time between two flashes. Hits in between hold the red. */
  flashGapMs: 500,
  hold: { ms: 350, fadeMs: 500 },
  /** With reduced motion there is no flash: one even tint while the hit lasts. */
  steady: 0.35,
  /** At this health or less, the edges of the screen pulse red until you respawn. */
  lowHp: 30,
};

export interface Red {
  /** When the last flash started. */
  peakAt: number;
  heavy: boolean;
  /** Hits that came too soon to flash again hold the red at `held` until this time. */
  holdUntil: number;
  held: number;
}

export const NO_RED: Red = { peakAt: -Infinity, heavy: false, holdUntil: -Infinity, held: 0 };

/** Whether a hit that took `lost` health from a gun doing `gunDamage` is a heavy one: a headshot does double. */
export function isHeavy(lost: number, gunDamage: number): boolean {
  return lost > gunDamage || lost >= HURT.heavyDamage;
}

export function takeHit(red: Red, now: number, heavy: boolean): Red {
  if (now - red.peakAt >= HURT.flashGapMs) return { ...red, peakAt: now, heavy };
  return { ...red, holdUntil: now + HURT.hold.ms, held: redness(red, now) };
}

/** How red the screen is, 0 to 1. `steady` is for reduced motion. */
export function redness(red: Red, now: number, steady = false): number {
  const c = red.heavy ? HURT.heavy : HURT.hit;
  const s = now - red.peakAt;
  const sinceHold = now - red.holdUntil;
  if (steady) return s < c.totalMs || sinceHold < HURT.hold.fadeMs ? HURT.steady : 0;
  let flash = 0;
  if (s >= 0 && s < c.settleMs) flash = c.peak + (c.settle - c.peak) * (s / c.settleMs);
  else if (s >= c.settleMs && s < c.totalMs) flash = c.settle * (1 - (s - c.settleMs) / (c.totalMs - c.settleMs));
  const held = sinceHold <= 0 ? red.held : red.held * Math.max(0, 1 - sinceHold / HURT.hold.fadeMs);
  return Math.max(flash, held);
}
