// The clip's timing: how fast the match plays at each moment of the clip, and what is on screen
// when. Full speed for the run-up, slow motion through the shot, a freeze frame, then the end
// card. Pure, so it's unit tested. The picture and the sound both follow the same speeds.

export const CLIP = {
  width: 720,
  height: 1280,
  fps: 30,
  /** How much of the match it shows, before and after the shot (ms). */
  before: 2300,
  after: 600,
  /** Slow motion starts this long before the shot (ms), at this speed. */
  slowBefore: 300,
  slow: 0.3,
  /** Slowing down, and coming to a stop, take this long in the clip (s). */
  easeIn: 0.25,
  easeOut: 0.4,
  /** The freeze frame and the end card (s). */
  freeze: 1.8,
  card: 1,
};

/** Less than this before the shot (ms) isn't worth a clip. */
const SHORTEST = 400;

export interface Timeline {
  /** When in the match the clip starts (ms, like the shot's time). */
  from: number;
  /** The speed at these moments of the clip (s), changing evenly from one to the next. */
  speeds: [t: number, speed: number][];
  /** When it starts to slow down, when the shot lands, freezes and cuts to the end card (s). */
  slowAt: number;
  shotAt: number;
  freezeAt: number;
  cardAt: number;
  duration: number;
}

/** The clip of a shot at `shot`, from the video between `first` and `last` (ms). Null if that's too little. */
export function timelineFor(shot: number, first: number, last: number): Timeline | null {
  const from = Math.max(first, shot - CLIP.before);
  if (shot - from < SHORTEST || last < shot) return null;
  const to = Math.min(last, shot + CLIP.after);
  // How much of the match goes by while it slows down, and while it stops.
  const easingIn = (CLIP.easeIn * 1000 * (1 + CLIP.slow)) / 2;
  const easingOut = (CLIP.easeOut * 1000 * CLIP.slow) / 2;
  const slowAt = Math.max(0, shot - CLIP.slowBefore - easingIn - from) / 1000;
  const slowFrom = slowAt + CLIP.easeIn;
  const slowFor = Math.max(0, to - easingOut - (from + slowAt * 1000 + easingIn)) / 1000 / CLIP.slow;
  const stopping = slowFrom + slowFor;
  const freezeAt = stopping + CLIP.easeOut;
  const cardAt = freezeAt + CLIP.freeze;
  const t: Timeline = {
    from,
    speeds: [[0, 1], [slowAt, 1], [slowFrom, CLIP.slow], [stopping, CLIP.slow], [freezeAt, 0]],
    slowAt,
    shotAt: 0,
    freezeAt,
    cardAt,
    duration: cardAt + CLIP.card,
  };
  return { ...t, shotAt: clipTimeOf(t, shot) };
}

/** What time in the match (ms) the clip shows at `t` seconds. */
export function matchTimeAt(tl: Timeline, t: number): number {
  let gone = 0;
  for (let i = 1; i < tl.speeds.length; i++) {
    const [t0, v0] = tl.speeds[i - 1], [t1, v1] = tl.speeds[i];
    const dt = Math.min(t, t1) - t0;
    if (dt <= 0) break;
    gone += dt * (v0 + ((v1 - v0) * dt) / (t1 - t0) / 2);
  }
  return tl.from + gone * 1000;
}

/** How fast the match is playing at `t` seconds. */
export function speedAt(tl: Timeline, t: number): number {
  for (let i = 1; i < tl.speeds.length; i++) {
    const [t0, v0] = tl.speeds[i - 1], [t1, v1] = tl.speeds[i];
    if (t < t1) return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
  }
  return 0;
}

/** When in the clip (s) a moment of the match is on screen, or as near as it gets. */
export function clipTimeOf(tl: Timeline, at: number): number {
  let low = 0, high = tl.freezeAt;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (matchTimeAt(tl, mid) < at) low = mid;
    else high = mid;
  }
  return high;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));

/** Somewhere in the picture: 0 to 1 across and down. */
export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Zoom {
  /** The point of the picture (0 to 1) that is in the middle, and how much bigger it is. */
  x: number;
  y: number;
  scale: number;
}

/**
 * The camera pushes in on the target through the slow motion: further for someone far away, and
 * never past the edge of the picture.
 */
export function zoomAt(tl: Timeline, t: number, target: Area): Zoom {
  const k = smooth(clamp((t - tl.slowAt) / (tl.shotAt - tl.slowAt || 1), 0, 1));
  const full = clamp(0.6 / (target.h || 1), 1.15, 1.9);
  const scale = 1 + (full - 1) * k;
  const edge = 0.5 / scale;
  return {
    scale,
    x: clamp(0.5 + (target.x + target.w / 2 - 0.5) * k, edge, 1 - edge),
    y: clamp(0.5 + (target.y + target.h / 2 - 0.5) * k, edge, 1 - edge),
  };
}

/** The second time the shot is shown: right up to them, and slowly closer still. Their head stays in the picture, under the score. */
export function closeUpAt(tl: Timeline, t: number, target: Area): Zoom {
  const k = clamp((t - tl.shotAt + KILLCAM.again) / (tl.freezeAt - tl.shotAt + KILLCAM.again), 0, 1);
  const scale = clamp(0.8 / (target.h || 1), 1.35, 2.6) * (1 + 0.14 * k);
  const edge = 0.5 / scale;
  return { scale, x: clamp(target.x + target.w / 2, edge, 1 - edge), y: clamp(target.y + target.h * 0.36, edge, 1 - edge) };
}

// ---------- the killcam ----------

/**
 * Right after a kill it's played live, like the end of a fight on TV: the run-up and the shot, then
 * the shot again from close up and slower still, which ends on the freeze frame. In clip seconds.
 */
export const KILLCAM = {
  /** The first time starts this long before it slows down, and is cut this long after the shot. */
  runUp: 1.3,
  past: 0.9,
  /** The second time starts this long before the shot, at this speed. */
  again: 0.9,
  speed: 0.75,
};

/** A part of the clip, played at `speed`. */
export interface Take {
  from: number;
  to: number;
  speed: number;
  close: boolean;
}

export function takesOf(tl: Timeline): Take[] {
  return [
    { from: Math.max(0, tl.slowAt - KILLCAM.runUp), to: Math.min(tl.freezeAt, tl.shotAt + KILLCAM.past), speed: 1, close: false },
    { from: Math.max(0, tl.shotAt - KILLCAM.again), to: tl.freezeAt, speed: KILLCAM.speed, close: true },
  ];
}

const lengthOf = (t: Take) => (t.to - t.from) / t.speed;
/** How long they take together (s), up to the freeze frame. */
export const takesLength = (takes: Take[]) => takes.reduce((sum, t) => sum + lengthOf(t), 0);

/** What is on `s` seconds in: which take, and which moment of the clip. After the last it stays on the freeze frame. */
export function takeAt(takes: Take[], s: number): { n: number; t: number; /** Seconds since this take began. */ since: number } {
  let start = 0;
  for (const [n, take] of takes.entries()) {
    const long = lengthOf(take);
    if (s < start + long) return { n, t: take.from + (s - start) * take.speed, since: s - start };
    start += long;
  }
  const last = takes.length - 1;
  return { n: last, t: takes[last].to + (s - start), since: s - start + lengthOf(takes[last]) };
}

/** The upright 9:16 middle of a camera picture, as big as fits, `zoom` times closer. */
export function cropOf(width: number, height: number, zoom: number): Area {
  const shape = CLIP.width / CLIP.height;
  const wide = width / height > shape;
  const h = (wide ? height : width / shape) / zoom, w = h * shape;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

/** A box in the camera's picture, as a part of that crop. It can reach past its edges. */
export function inCrop(box: Area, crop: Area): Area {
  return { x: (box.x - crop.x) / crop.w, y: (box.y - crop.y) / crop.h, w: box.w / crop.w, h: box.h / crop.h };
}
