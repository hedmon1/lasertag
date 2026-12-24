import { describe, expect, it } from 'vitest';
import { buildShowcase } from '../../src/ui/gunModel.ts';
import { SHAPES } from '../../src/ui/gunShapes.ts';
import { GUNS } from '../../src/game/guns.ts';

function points(polys: { points: string }[], offset: [number, number] = [0, 0]): [number, number][] {
  return polys.flatMap((p) => p.points.split(' ').map((s) => s.split(',').map(Number))).map(([x, y]) => [x + offset[0], y + offset[1]]);
}

describe('every gun has a model', () => {
  it('one shape per gun in the catalog', () => {
    expect(Object.keys(SHAPES).sort()).toEqual(GUNS.map((g) => g.id).sort());
  });
});

describe('Armory showcase', () => {
  it.each(GUNS.map((g) => g.id))('%s fits its box and points right', (id) => {
    const s = buildShowcase(SHAPES[id], 300, 130);
    const pts = points([...s.parts.body, ...s.parts.action]);
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(-0.01);
      expect(x).toBeLessThanOrEqual(300.01);
      expect(y).toBeGreaterThanOrEqual(-0.01);
      expect(y).toBeLessThanOrEqual(130.01);
    }
    // The barrel ends at the right, in the box.
    expect(s.muzzle[0]).toBeGreaterThan(300 * 0.7);
    expect(s.muzzle[1]).toBeGreaterThan(0);
    expect(s.muzzle[1]).toBeLessThan(130);
  });
});
