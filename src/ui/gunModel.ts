// The guns are boxes in 3D. This file says what a box and a gun are, and draws a gun side-on as
// flat polygons for the Armory. The first-person gun is drawn by viewmodel/. The shapes
// themselves are in gunShapes.ts.

export type V3 = [number, number, number];
export type V2 = [number, number];

export type Face = 'left' | 'right' | 'top' | 'bottom' | 'back' | 'front';
export interface Decal {
  face: Face;
  u: [number, number];
  v: [number, number];
  color: string;
  /** Lit from inside: not shaded with the face. */
  glow?: boolean;
}
export interface Box {
  min: V3;
  max: V3;
  color: string;
  decals?: Decal[];
}

/** One gun, in gun-local coordinates: x right, y up, z forward; the origin is the rear-top-centre of the receiver. */
export interface GunShape {
  /** Parts that never move. */
  body: Box[];
  /** The part that cycles after a shot: slide, bolt, pump or hammer. */
  action: Box[];
  /** How far and which way the action travels when it cycles. */
  travel: V3;
  /** Height of the bore below the top of the receiver, and where the muzzle ends. */
  bore: number;
  muzzle: number;
  /** Where a spent casing comes out. */
  ejection: V3;
}

export interface Poly {
  points: string;
  fill: string;
  outline: boolean;
}

const FOCAL = 400;

function normalize([x, y, z]: V3): V3 {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A camera looking at a gun: how gun-local points land in camera space and on screen. */
interface View {
  /** Gun-local direction to camera space: pitch, then yaw. */
  rotate(v: V3): V3;
  toCamera(p: V3): V3;
  /** A gun-local point to screen coordinates. */
  project(p: V3): V2;
  light: V3;
}

function makeView(o: { origin: V3; pitch: number; yaw: number; light: V3 }): View {
  const [cp, sp, cyw, syw] = [Math.cos(o.pitch), Math.sin(o.pitch), Math.cos(o.yaw), Math.sin(o.yaw)];
  const rotate = ([x, y, z]: V3): V3 => {
    const y1 = y * cp - z * sp;
    const z1 = y * sp + z * cp;
    return [x * cyw + z1 * syw, y1, -x * syw + z1 * cyw];
  };
  const toCamera = (p: V3): V3 => {
    const r = rotate(p);
    return [r[0] + o.origin[0], r[1] + o.origin[1], r[2] + o.origin[2]];
  };
  return {
    rotate,
    toCamera,
    project: (p) => {
      const [x, y, z] = toCamera(p);
      return [(-FOCAL * x) / z, (-FOCAL * y) / z]; // mirrored, so the gun points right
    },
    light: o.light,
  };
}

export const FACES: Face[] = ['left', 'right', 'top', 'bottom', 'back', 'front'];
export const NORMALS: Record<Face, V3> = {
  left: [-1, 0, 0],
  right: [1, 0, 0],
  top: [0, 1, 0],
  bottom: [0, -1, 0],
  back: [0, 0, -1],
  front: [0, 0, 1],
};

/** A point on a box face; u and v run 0 to 1 across it (see each case). */
export function facePoint(b: Box, f: Face, u: number, v: number): V3 {
  const [x0, y0, z0] = b.min;
  const [x1, y1, z1] = b.max;
  const X = (t: number) => x0 + (x1 - x0) * t;
  const Y = (t: number) => y0 + (y1 - y0) * t;
  const Z = (t: number) => z0 + (z1 - z0) * t;
  switch (f) {
    case 'left': return [x0, Y(v), Z(u)]; // u rear to front, v bottom to top
    case 'right': return [x1, Y(v), Z(1 - u)];
    case 'top': return [X(v), y1, Z(u)]; // u rear to front, v left to right
    case 'bottom': return [X(v), y0, Z(1 - u)];
    case 'back': return [X(u), Y(v), z0]; // u left to right, v bottom to top
    case 'front': return [X(1 - u), Y(v), z1];
  }
}

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (s: number) => Math.min(255, Math.round(((n >> s) & 255) * k));
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}

interface RawPoly {
  pts: V2[];
  fill: string;
  outline: boolean;
}

function quad(view: View, b: Box, f: Face, u: [number, number], v: [number, number]): V2[] {
  return [
    view.project(facePoint(b, f, u[0], v[0])),
    view.project(facePoint(b, f, u[1], v[0])),
    view.project(facePoint(b, f, u[1], v[1])),
    view.project(facePoint(b, f, u[0], v[1])),
  ];
}

/** The faces of a box the camera can see, shaded, with their decals on top. */
function visibleFaces(view: View, b: Box): { face: Face; polys: RawPoly[] }[] {
  const out: { face: Face; polys: RawPoly[] }[] = [];
  for (const f of Object.keys(NORMALS) as Face[]) {
    const n = view.rotate(NORMALS[f]);
    if (dot(n, view.toCamera(facePoint(b, f, 0.5, 0.5))) >= 0) continue; // facing away
    const k = 0.56 + 0.44 * Math.max(0, dot(n, view.light));
    const polys: RawPoly[] = [{ pts: quad(view, b, f, [0, 1], [0, 1]), fill: shade(b.color, k), outline: true }];
    for (const d of b.decals ?? []) {
      if (d.face === f) polys.push({ pts: quad(view, b, f, d.u, d.v), fill: d.glow ? d.color : shade(d.color, k), outline: false });
    }
    out.push({ face: f, polys });
  }
  return out;
}

function centreDistance(view: View, b: Box): number {
  const c = view.toCamera([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]);
  return Math.hypot(...c);
}

/** Painter's order within a part: farthest box first. */
function partPolys(view: View, boxes: Box[]): RawPoly[] {
  return [...boxes].sort((a, b) => centreDistance(view, b) - centreDistance(view, a)).flatMap((b) => visibleFaces(view, b).flatMap((f) => f.polys));
}

const fmt = (ps: V2[], at: (p: V2) => V2) => ps.map((p) => at(p).map((n) => n.toFixed(1)).join(',')).join(' ');

function boxCentre(boxes: Box[]): V3 {
  const lo = [0, 1, 2].map((i) => Math.min(...boxes.map((b) => b.min[i])));
  const hi = [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b.max[i])));
  return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
}

export interface Showcase {
  parts: { body: Poly[]; action: Poly[] };
  /** The end of the barrel, for a muzzle flash. */
  muzzle: V2;
  width: number;
  height: number;
}

/**
 * The gun side-on for the Armory: seen from its left and a little above and behind, then
 * mirrored so it points right (the shapes are symmetric apart from decals). Fitted to the
 * box, so every gun fills the display case.
 */
export function buildShowcase(shape: GunShape, w: number, h: number): Showcase {
  const view = makeView({
    origin: [0, 0, 7],
    pitch: 0.32,
    yaw: -Math.PI / 2 + 0.38,
    light: normalize([0.45, 0.8, -0.5]),
  });
  // Turn about the middle of the gun, not its back.
  const c = boxCentre([...shape.body, ...shape.action]);
  const shift = (b: Box): Box => ({ ...b, min: [b.min[0] - c[0], b.min[1] - c[1], b.min[2] - c[2]], max: [b.max[0] - c[0], b.max[1] - c[1], b.max[2] - c[2]] });
  const raw = { body: partPolys(view, shape.body.map(shift)), action: partPolys(view, shape.action.map(shift)) };
  const pts = [...raw.body, ...raw.action].flatMap((p) => p.pts);
  const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0]));
  const y0 = Math.min(...pts.map((p) => p[1])), y1 = Math.max(...pts.map((p) => p[1]));
  const pad = 6;
  const s = Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (y1 - y0));
  const ox = (w - s * (x1 - x0)) / 2, oy = (h - s * (y1 - y0)) / 2;
  const at = ([x, y]: V2): V2 => [ox + (x - x0) * s, oy + (y - y0) * s];
  const out = (ps: RawPoly[]) => ps.map((p) => ({ points: fmt(p.pts, at), fill: p.fill, outline: p.outline }));
  const muzzle = at(view.project([-c[0], shape.bore - c[1], shape.muzzle - c[2]]));
  return { parts: { body: out(raw.body), action: out(raw.action) }, muzzle, width: w, height: h };
}
