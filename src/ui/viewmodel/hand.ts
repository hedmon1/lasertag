// The right hand and sleeve that hold every gun. All six grips are in the same place
// (gunShapes.ts), so one hand fits them all.
import type { Box, V3 } from '../gunModel.ts';

const GLOVE = '#8a5a34';
const CREASE = '#4a2c16';
const SLEEVE = '#8a4fe0';
const LIME = '#c6ff3a';

/** Fingers round the grip, thumb along the left side, trigger finger resting on the frame. */
export const HAND: Box[] = [
  {
    min: [-0.155, -0.92, -0.04],
    max: [0.155, -0.5, 0.4],
    color: GLOVE,
    decals: [
      { face: 'left', u: [0.62, 1], v: [0.24, 0.27], color: CREASE },
      { face: 'left', u: [0.62, 1], v: [0.49, 0.52], color: CREASE },
      { face: 'left', u: [0.62, 1], v: [0.74, 0.77], color: CREASE },
    ],
  },
  { min: [-0.18, -0.53, 0.04], max: [-0.1, -0.44, 0.26], color: GLOVE },
  { min: [-0.15, -0.47, 0.36], max: [-0.1, -0.4, 0.64], color: GLOVE },
];

/** The forearm, in its own space: the wrist is the origin and it runs back along -z. */
export const ARM: Box[] = [
  { min: [-0.17, -0.27, -0.2], max: [0.17, 0.27, 0], color: LIME },
  { min: [-0.21, -0.31, -2.2], max: [0.21, 0.31, -0.18], color: SLEEVE },
];
export const WRIST: V3 = [0, -0.74, 0];

/** What recoil and the reload turn around: the middle of the hand. */
export const PIVOT: V3 = [0, -0.7, 0.18];
