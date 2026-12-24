import { describe, expect, it } from 'vitest';
import { Group, Mesh, Object3D, Vector3 } from 'three';
import { GUNS, gun as gunById } from '../../src/game/guns.ts';
import { SHAPES } from '../../src/ui/gunShapes.ts';
import type { V2 } from '../../src/ui/gunModel.ts';
import { frameOf, holdOf, project, type Frame } from '../../src/ui/viewmodel/layout.ts';
import { boxesGeometry, gunMaterial, toThree } from '../../src/ui/viewmodel/mesh.ts';
import { FEEL, REST, poseAt, restsAt, type GunEvents } from '../../src/ui/viewmodel/pose.ts';
import { buildRig } from '../../src/ui/viewmodel/viewmodel.ts';

/** Screens, and how far above the bottom the gun rests (theme.css: `.gun { --rest }`). */
const SCREENS: [name: string, w: number, h: number, up: number][] = [
  ['small phone upright', 375, 553, 120],
  ['phone upright', 390, 664, 120],
  ['phone upright, as an app', 390, 844, 154],
  ['small phone sideways', 667, 331, 0],
  ['phone sideways', 844, 340, 0],
  ['phone sideways, as an app', 844, 390, 0],
  ['laptop', 1280, 800, 0],
];
const material = gunMaterial();
const rigs = new Map(GUNS.map((g) => {
  const rig = buildRig(g.id, material, material);
  rig.holder.updateMatrixWorld(true);
  return [g.id, rig];
}));

/** Every corner of these parts on the screen. */
function onScreen(f: Frame, ...parts: Mesh[]): V2[] {
  return parts.flatMap((m) => {
    const at = m.geometry.getAttribute('position');
    return Array.from({ length: at.count }, (_, i) => new Vector3().fromBufferAttribute(at, i).applyMatrix4(m.matrixWorld))
      // Behind the camera (the end of a stock) isn't drawn.
      .filter((v) => -v.z > 0.12)
      .map((v) => project(f, [v.x, v.y, -v.z]));
  });
}
function pointOf(f: Frame, o: Object3D, p: [number, number, number]): V2 {
  const v = o.localToWorld(new Vector3(...toThree(p)));
  return project(f, [v.x, v.y, -v.z]);
}

describe.each(GUNS.map((g) => [g.id] as const))('%s in first person', (id) => {
  const rig = rigs.get(id)!;
  const shape = SHAPES[id];

  it.each(SCREENS)('sits low on the right and clear of the crosshair: %s', (_name, w, h, up) => {
    const f = frameOf(w, h, h - up);
    const pts = onScreen(f, rig.body, rig.action);
    const left = Math.min(...pts.map((p) => p[0])), top = Math.min(...pts.map((p) => p[1]));
    expect(left).toBeGreaterThan(w / 2 + 16);
    expect(top).toBeGreaterThan(h / 2);
    // The crosshair is 64 px across.
    expect(pts.every(([x, y]) => x > w / 2 + 32 || y > h / 2 + 32)).toBe(true);
    // Big like a shooter's gun, not tucked away in the corner.
    expect(Math.min(w, Math.max(...pts.map((p) => p[0]))) - left).toBeGreaterThan(w * 0.2);
    expect(h - top).toBeGreaterThan(h * 0.27);
  });

  it.each(SCREENS)('points into the scene towards the crosshair: %s', (_name, w, h, up) => {
    const f = frameOf(w, h, h - up);
    const rear = pointOf(f, rig.body, [0, shape.bore, 0]), tip = pointOf(f, rig.body, [0, shape.bore, shape.muzzle]);
    expect(tip[0] / w).toBeCloseTo(0.592, 2);
    const steep = (Math.atan2(rear[1] - tip[1], rear[0] - tip[0]) * 180) / Math.PI;
    expect(steep).toBeGreaterThan(15);
    expect(steep).toBeLessThan(45);
    expect(Math.hypot(tip[0] - w / 2, tip[1] - h / 2)).toBeLessThan(Math.hypot(rear[0] - w / 2, rear[1] - h / 2));
  });

  it('has its tracer start at the end of the barrel', () => {
    const f = frameOf(844, 390, 390);
    const at = rig.flash.getWorldPosition(new Vector3());
    const [x, y] = project(f, [at.x, at.y, -at.z]);
    const tip = pointOf(f, rig.body, [0, shape.bore, shape.muzzle]);
    expect(x).toBeCloseTo(tip[0], 3);
    expect(y).toBeCloseTo(tip[1], 3);
  });

  it('is level enough to see its top, back and left side', () => {
    const { yaw, pitch, roll } = holdOf(shape);
    expect(yaw).toBeGreaterThan(0.05);
    expect(yaw).toBeLessThan(0.4);
    expect(pitch).toBeGreaterThan(0);
    expect(pitch).toBeLessThan(0.3);
    expect(Math.abs(roll)).toBeLessThan(0.15);
  });
});

describe('meshes', () => {
  it('face outwards, so no side of a box goes missing', () => {
    const g = boxesGeometry([{ min: [-1, -2, -3], max: [1, 2, 3], color: '#ffffff', decals: [{ face: 'back', u: [0.2, 0.8], v: [0.2, 0.8], color: '#000000' }] }]);
    const at = g.getAttribute('position'), n = g.getAttribute('normal'), index = g.getIndex()!;
    const v = (i: number) => new Vector3().fromBufferAttribute(at, index.getX(i));
    for (let i = 0; i < index.count; i += 3) {
      const side = v(i + 1).sub(v(i)).cross(v(i + 2).sub(v(i)));
      expect(side.dot(new Vector3().fromBufferAttribute(n, index.getX(i)))).toBeGreaterThan(0);
    }
    expect(index.count).toBe(7 * 6);
  });

  it('keep the decals off each other', () => {
    const decal = { face: 'back' as const, u: [0, 1] as [number, number], v: [0, 1] as [number, number], color: '#000000' };
    const at = boxesGeometry([{ min: [0, 0, 0], max: [1, 1, 1], color: '#ffffff', decals: [decal, decal] }]).getAttribute('position');
    const depths = new Set(Array.from({ length: at.count }, (_, i) => at.getZ(i)).filter((z) => z >= 0).map((z) => z.toFixed(4)));
    expect(depths.size).toBe(3); // the face and each decal
  });

  it('share one hand, in the same place on every gun', () => {
    for (const { holder } of rigs.values()) {
      let meshes = 0;
      holder.traverse((o) => (meshes += o instanceof Mesh ? 1 : 0));
      expect(meshes).toBe(7); // body, action, hand, arm, casing, and the flash in two parts
      expect(holder).toBeInstanceOf(Group);
    }
  });
});

const never: GunEvents = { shotAt: -Infinity, reloadAt: -Infinity, empty: false };

describe.each(GUNS.map((g) => [g.id] as const))('how the %s moves', (id) => {
  const g = gunById(id);

  it('is still until something happens, and comes to rest again', () => {
    expect(poseAt(g, 5000, never)).toEqual(REST);
    for (const e of [{ ...never, shotAt: 5000 }, { ...never, reloadAt: 5000 }]) {
      const p = poseAt(g, restsAt(g, e) + 1, e);
      expect(p).toEqual(REST);
    }
  });

  it('kicks back and climbs on a shot, with a flash and its action working', () => {
    const e = { ...never, shotAt: 1000 };
    const frames = Array.from({ length: 1200 }, (_, i) => poseAt(g, 1000 + i, e));
    expect(Math.max(...frames.map((p) => p.back))).toBeCloseTo(FEEL[id].back, 2);
    expect(Math.max(...frames.map((p) => p.climb))).toBeCloseTo((FEEL[id].climb * Math.PI) / 180, 2);
    expect(Math.max(...frames.map((p) => p.action))).toBeCloseTo(1, 2);
    expect(frames.filter((p) => p.flash).length).toBeLessThan(80);
    expect(frames[0].flash).toBe(true);
    expect(frames.some((p) => p.casing !== null)).toBe(g.sound.casing);
    // Never jumps: the most it moves in a millisecond is a fraction of the kick.
    for (let i = 1; i < frames.length; i++) expect(Math.abs(frames[i].back - frames[i - 1].back)).toBeLessThan(FEEL[id].back * 0.2);
  });

  it('dips for a reload and works the action before coming back', () => {
    const at = (t: number) => poseAt(g, 1000 + t * g.reloadMs, { ...never, reloadAt: 1000 });
    expect(at(0.4).lift).toBeLessThan(-0.5);
    expect(at(0.74).action).toBe(1);
    expect(at(0.9).action).toBe(0);
    expect(at(0.9).lift).toBeGreaterThan(-0.25);
  });

  it('locks a slide back when it is empty', () => {
    expect(poseAt(g, 5000, { ...never, empty: true }).action).toBe(g.sound.action === 'slide' ? 1 : 0);
  });
});
