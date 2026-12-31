// Puts a flat box from the page onto a screen in the 3D picture. Pure, unit tested.

export type Point = [x: number, y: number];

/**
 * The CSS matrix that takes a box of this size to these four corners: top left, top right, bottom
 * right, bottom left. A tilted screen's far side is shorter, which a plain 2D transform can't do.
 */
export function onto([w, h]: Point, [a, b, c, d]: [Point, Point, Point, Point]): string {
  const dx1 = b[0] - c[0], dx2 = d[0] - c[0], dx3 = a[0] - b[0] + c[0] - d[0];
  const dy1 = b[1] - c[1], dy2 = d[1] - c[1], dy3 = a[1] - b[1] + c[1] - d[1];
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (dx3 * dy2 - dx2 * dy3) / det, k = (dx1 * dy3 - dx3 * dy1) / det;
  // From a square of 1 by 1, then the box's own size.
  const m = [
    (b[0] - a[0] + g * b[0]) / w, (b[1] - a[1] + g * b[1]) / w, 0, g / w,
    (d[0] - a[0] + k * d[0]) / h, (d[1] - a[1] + k * d[1]) / h, 0, k / h,
    0, 0, 1, 0,
    a[0], a[1], 0, 1,
  ];
  return `matrix3d(${m.map((v) => Number(v.toFixed(8))).join(',')})`;
}
