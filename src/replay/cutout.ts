// Working on a cut-out: which spots are the person, whether it came out well enough to use, and
// the white rim around a sticker. Plain numbers in and out, so it's unit tested.
//
// A mask says for every spot of a picture, row by row, how surely it's a person (0 to 1).
import type { Area } from './timeline.ts';

/** A spot is the person from here up. */
const SURE = 0.5;
/** How far past the detector's box an arm or a foot can reach, as a part of its size. */
const REACH = 0.12;

/** The spots joined to each other where `on` is true: a number per spot (0 for none), and how big each one is. */
function islands(on: (i: number) => boolean, w: number, h: number): { label: Int32Array; sizes: number[] } {
  const label = new Int32Array(w * h), sizes = [0], stack: number[] = [];
  for (let start = 0; start < label.length; start++) {
    if (label[start] || !on(start)) continue;
    const id = sizes.length;
    let size = 0;
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!, x = i % w;
      size++;
      for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (n < 0 || n >= label.length || label[n] || !on(n)) continue;
        label[n] = id;
        stack.push(n);
      }
    }
    sizes.push(size);
  }
  return { label, sizes };
}

/**
 * Just the person in `box` (in spots): not the friend beside them or a chair the AI wasn't sure
 * about. Small gaps in them are filled: a dark patch on a shirt isn't a hole.
 */
export function onlyThem(mask: Float32Array, w: number, h: number, box: Area): Float32Array {
  const x0 = box.x - box.w * REACH, x1 = box.x + box.w * (1 + REACH), y0 = box.y - box.h * REACH, y1 = box.y + box.h * (1 + REACH);
  const near = (i: number) => {
    const x = i % w, y = (i - x) / w;
    return x >= x0 && x <= x1 && y >= y0 && y <= y1;
  };
  const { label, sizes } = islands((i) => mask[i] >= SURE && near(i), w, h);
  const main = sizes.indexOf(Math.max(...sizes.slice(1), 0));
  const out = new Float32Array(mask.length);
  if (main < 1) return out;
  // Their soft edge comes along: the spots right beside them.
  for (let i = 0; i < out.length; i++) {
    if (label[i] !== main) continue;
    const x = i % w;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const n = i + dy * w + dx;
        if (x + dx >= 0 && x + dx < w && n >= 0 && n < out.length && (label[n] === main || mask[n] < SURE)) out[n] = mask[n];
      }
    }
  }
  const gaps = islands((i) => out[i] < SURE, w, h);
  for (let i = 0; i < out.length; i++) if (gaps.label[i] && gaps.sizes[gaps.label[i]] < sizes[main] * 0.02) out[i] = 1;
  return out;
}

export interface Cut {
  /** How much of the detector's box the cut-out fills, and how much of its height. */
  fills: number;
  tall: number;
  /** How far under the top of the box it starts, as a part of its height. A lot: the head is missing. */
  headGap: number;
  /** How much of it the AI wasn't sure about. */
  unsure: number;
}

/** What a cut-out looks like in numbers. */
export function measure(mask: Float32Array, w: number, box: Area): Cut {
  let n = 0, soft = 0, top = Infinity, bottom = -1;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] > 0.15 && mask[i] < 0.85) soft++;
    if (mask[i] < SURE) continue;
    n++;
    const y = Math.floor(i / w);
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  if (!n) return { fills: 0, tall: 0, headGap: 1, unsure: 1 };
  return { fills: n / (box.w * box.h), tall: (bottom + 1 - top) / box.h, headGap: (top - box.y) / box.h, unsure: soft / n };
}

/** For every spot, how far it is from the nearest one that is `on` (Felzenszwalb and Huttenlocher). */
export function distances(on: (i: number) => boolean, w: number, h: number): Float32Array {
  const FAR = 1e10, d = new Float32Array(w * h), n = Math.max(w, h);
  for (let i = 0; i < d.length; i++) d[i] = on(i) ? 0 : FAR;
  const f = new Float32Array(n), v = new Int32Array(n), z = new Float32Array(n + 1);
  const line = (from: number, step: number, size: number) => {
    for (let q = 0; q < size; q++) f[q] = d[from + q * step];
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < size; q++) {
      const meets = () => (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      let s = meets();
      while (s <= z[k]) {
        k--;
        s = meets();
      }
      v[++k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < size; q++) {
      while (z[k + 1] < q) k++;
      d[from + q * step] = (q - v[k]) ** 2 + f[v[k]];
    }
  };
  for (let x = 0; x < w; x++) line(x, w, h);
  for (let y = 0; y < h; y++) line(y * w, 1, w);
  for (let i = 0; i < d.length; i++) d[i] = Math.sqrt(d[i]);
  return d;
}

/**
 * What goes behind a sticker (RGBA): white for `rim` spots all the way around what's drawn, then a
 * thin dark line so it shows on a white chat. Anything the rim closes off is white too.
 */
export function dieCut(alpha: (i: number) => number, w: number, h: number, rim: number, line: number, ink: readonly [number, number, number]): Uint8ClampedArray<ArrayBuffer> {
  const d = distances((i) => alpha(i) >= 128, w, h);
  const outside = islands((i) => d[i] > rim, w, h);
  // Open to the outside: the ones that touch the picture's edge.
  const open = new Set<number>();
  for (let x = 0; x < w; x++) open.add(outside.label[x]).add(outside.label[(h - 1) * w + x]);
  for (let y = 0; y < h; y++) open.add(outside.label[y * w]).add(outside.label[y * w + w - 1]);
  const shut = (i: number) => outside.label[i] > 0 && !open.has(outside.label[i]);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < d.length; i++) {
    // Beside a closed-off gap there's no edge to soften.
    const inside = shut(i) || (d[i] > rim - 2 && [i - 1, i + 1, i - w, i + w, i - w - 1, i - w + 1, i + w - 1, i + w + 1].some(shut));
    // Half a spot of softness on each edge.
    const all = inside ? 1 : Math.min(1, Math.max(0, rim + line + 0.5 - d[i]));
    const white = inside ? 1 : Math.min(1, Math.max(0, rim + 0.5 - d[i]));
    for (let c = 0; c < 3; c++) out[i * 4 + c] = ink[c] + (255 - ink[c]) * white;
    out[i * 4 + 3] = all * 255;
  }
  return out;
}

/**
 * How much brighter a photo should be: up to twice, until its lightest parts (the top twentieth)
 * are near white. `px` is RGBA; see-through spots don't count. 1 for a photo that's fine.
 */
export function lift(px: Uint8ClampedArray): number {
  const counts = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 200) continue;
    counts[Math.round(0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2])]++;
    n++;
  }
  let light = 255, seen = 0;
  while (light > 0 && (seen += counts[light]) < n * 0.05) light--;
  return n ? Math.min(2, Math.max(1, 215 / Math.max(1, light))) : 1;
}

/** Good enough to stand on its own. If not, the sticker is a framed photo instead. */
export function isClean(c: Cut): boolean {
  return c.fills > 0.14 && c.fills < 0.94 && c.tall > 0.7 && c.headGap < 0.15 && c.unsure < 0.45;
}

/** The smallest box around the person. */
export function boundsOf(mask: Float32Array, w: number): Area {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] < SURE) continue;
    const x = i % w, y = (i - x) / w;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return { x: x0, y: y0, w: x1 + 1 - x0, h: y1 + 1 - y0 };
}
