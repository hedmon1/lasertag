// What scrolling does to the buildings under the home page. Pure, unit tested.

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/**
 * How built each one should be, and how far apart it has flown, when the page is `pos` screens into
 * the section: 0 is the first one's place, 1 the second's. Each is whole around its own place.
 */
export function wanted(pos: number, i: number, n: number): { built: number; gone: number } {
  return {
    built: clamp((pos - (i - (i ? 0.5 : 0.85))) / (i ? 0.38 : 0.7)),
    gone: i === n - 1 ? 0 : clamp((pos - (i + 0.14)) / 0.4),
  };
}

/** Never faster than this, however fast the page is scrolled: a whole building takes this long (s). */
export const TAKES = { building: 1.7, leaving: 0.7 };

export const towards = (now: number, want: number, step: number) => (Math.abs(want - now) <= step ? want : now + Math.sign(want - now) * step);
