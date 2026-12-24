// Where the gun sits: how it's held in front of the camera, and how that lands on a screen of
// any shape. Pure numbers, unit tested.
import type { GunShape, V2, V3 } from '../gunModel.ts';

/** Half the width of the view at a distance of 1. It's the same upright and sideways, so a gun
 *  covers the same share of the width however the phone is held... */
const HALF_WIDTH = Math.tan((38 * Math.PI) / 180);
/** ...then brought this much closer upright, where the screen is narrow and there's height to spare. */
const UPRIGHT_ZOOM = 1.5;
/** The middle of the view is this far above where the gun rests, in screen widths. */
const CENTRE_UP = 0.23;
/** Every muzzle ends up this far right of the middle of the view, in screen widths. */
const MUZZLE_RIGHT = 0.092;

/** A screen seen by the gun's camera: `f` pixels per unit at a distance of 1, centred on cx, cy. */
export interface Frame {
  f: number;
  cx: number;
  cy: number;
}

/** `rest` is where the gun rests, in pixels from the top: the screen's bottom edge, or higher. */
export function frameOf(width: number, height: number, rest: number): Frame {
  const zoom = height > width ? UPRIGHT_ZOOM : 1;
  return {
    f: (zoom * width) / 2 / HALF_WIDTH,
    // Closer also moves the muzzle right, so slide it back.
    cx: width * (0.5 - MUZZLE_RIGHT * (zoom - 1)),
    // On a very wide screen the view would sit too high: never above the crosshair.
    cy: Math.max(height / 2, rest - CENTRE_UP * zoom * width),
  };
}

/** How the gun is held: camera space is x right, y up, z forward. */
export interface Hold {
  /** Where the rear-top-centre of the receiver sits. */
  at: V3;
  /** Turns in radians: left, up, and tipping over to the left. */
  yaw: number;
  pitch: number;
  roll: number;
}

const AT: V3 = [0.72, -0.31, 1.75];
/** A gun with a tall sight is held this much lower for each unit of height, to stay low on the screen. */
const LOWER = 0.55;
/** How far ahead the barrel's line rises to the middle of the view. */
const LEVEL_AT = 5;

/** The gun turned towards the crosshair just enough to bring its muzzle to MUZZLE_RIGHT. */
export function holdOf(shape: GunShape): Hold {
  const top = Math.max(...[...shape.body, ...shape.action].map((b) => b.max[1]));
  const [x, y, z] = [AT[0], AT[1] - LOWER * top, AT[2]];
  const slope = MUZZLE_RIGHT * 2 * HALF_WIDTH;
  const yaw = Math.asin((x - slope * z) / (shape.muzzle * Math.hypot(1, slope))) - Math.atan(slope);
  return { at: [x, y, z], yaw, pitch: Math.atan2(-(y + shape.bore), LEVEL_AT - z), roll: 0.06 };
}

export function project(f: Frame, [x, y, z]: V3): V2 {
  return [f.cx + (f.f * x) / z, f.cy - (f.f * y) / z];
}
