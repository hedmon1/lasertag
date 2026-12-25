import { afterEach, describe, expect, it } from 'vitest';
import { Group, Mesh, Object3D, Vector3 } from 'three';
import { GUNS } from '../../src/game/guns.ts';
import { SHAPES } from '../../src/ui/gunShapes.ts';
import type { V2 } from '../../src/ui/gunModel.ts';
import { frameOf, holdOf, project, type Frame } from '../../src/ui/viewmodel/layout.ts';
import { boxesGeometry, gunMaterial, toThree } from '../../src/ui/viewmodel/mesh.ts';
import { BOB, MAX_CASINGS, REST, SWAY, poseAt, type GunEvent, type Pose } from '../../src/ui/viewmodel/pose.ts';
import { buildRig, poseRig } from '../../src/ui/viewmodel/viewmodel.ts';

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
/** Points all along their edges: a long edge can cross something that neither of its ends touches. */
function edges(f: Frame, ...parts: Mesh[]): V2[] {
  return parts.flatMap((m) => {
    const at = m.geometry.getAttribute('position'), index = m.geometry.getIndex()!;
    const v = Array.from({ length: at.count }, (_, i) => new Vector3().fromBufferAttribute(at, i).applyMatrix4(m.matrixWorld));
    const pts: V2[] = [];
    for (let i = 0; i < index.count; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) for (let k = 0; k < 6; k++) {
      const p = v[index.getX(i + a)].clone().lerp(v[index.getX(i + b)], k / 6);
      if (-p.z > 0.12) pts.push(project(f, [p.x, p.y, -p.z]));
    }
    return pts;
  });
}
function pointOf(f: Frame, o: Object3D, p: [number, number, number]): V2 {
  const v = o.localToWorld(new Vector3(...toThree(p)));
  return project(f, [v.x, v.y, -v.z]);
}

/** Raised a while ago. */
const UP: GunEvent = { kind: 'hold', at: 0, on: true };
const NOW = 20_000;

describe.each(GUNS.map((g) => [g.id, g] as const))('%s in first person', (id, g) => {
  const rig = rigs.get(id)!;
  const shape = SHAPES[id];
  const pose = (p: Pose) => {
    poseRig(id, rig, p);
    rig.holder.updateMatrixWorld(true);
  };
  afterEach(() => pose(REST));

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

  it.each(SCREENS)('stays that way through a whole breath: %s', (_name, w, h, up) => {
    const f = frameOf(w, h, h - up);
    for (let t = 0; t < 2 * BOB.ms; t += 150) {
      pose(poseAt(g, NOW + t, [UP]));
      const pts = edges(f, rig.body, rig.action);
      // Half a pixel more, for the soft edge it's painted with.
      expect(pts.filter(([x, y]) => x < w / 2 + 32.5 && y < h / 2 + 32.5), `${t} ms in`).toEqual([]);
      expect(pts.every(([x]) => x > w / 2 + 16)).toBe(true);
    }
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

  // Everything that can happen to it, a frame at a time.
  const shots = Array.from({ length: 12 }, (_, i): GunEvent => ({ kind: 'shot', at: NOW + i * (g.burst?.gapMs ?? g.fireMs), last: false }));
  const turning = (left: number, up: number): GunEvent[] => Array.from({ length: 60 }, (_, i) => ({ kind: 'turn', at: NOW + i * 16, left, up }));
  const MOVES: [string, GunEvent[], number][] = [
    ['coming up', [{ kind: 'hold', at: NOW, on: true }], 900],
    ['firing without a break', [UP, ...shots], 12 * (g.burst?.gapMs ?? g.fireMs) + 600],
    ['reloading', [UP, { kind: 'reload', at: NOW }], g.reloadMs],
    ['spinning right', [UP, ...turning(-0.2, 0)], 1500],
    ['spinning left', [UP, ...turning(0.2, 0)], 1500],
    ['swinging down', [UP, ...turning(0, -0.2)], 1500],
    ['swinging up', [UP, ...turning(0, 0.2)], 1500],
  ];
  it.each(MOVES)('never covers the crosshair: %s', (_name, events, ms) => {
    for (let t = 0; t <= ms; t += 40) {
      const p = poseAt(g, NOW + t, events);
      if (p.hidden) continue;
      pose(p);
      for (const [name, w, h, up] of SCREENS) {
        const near = edges(frameOf(w, h, h - up), rig.body, rig.action).filter(([x, y]) => x < w / 2 + 20 && y < h / 2 + 20);
        expect(near, `${name}, ${t} ms in`).toEqual([]);
      }
    }
  });

  it.each(SCREENS)('is out of view when it is put away or scoped: %s', (_name, w, h, up) => {
    pose(poseAt(g, NOW, []));
    const parts: Mesh[] = [];
    rig.holder.traverse((o) => o instanceof Mesh && o.parent !== rig.flash && !rig.casings.includes(o) && parts.push(o));
    expect(parts.length).toBe(4); // body, action, hand and arm
    expect(Math.min(...onScreen(frameOf(w, h, h - up), ...parts).map((p) => p[1]))).toBeGreaterThan(h);
  });

  it('moves the way the pose says', () => {
    const f = frameOf(844, 390, 390);
    const tip = (p: Partial<Pose>) => {
      pose({ ...REST, ...p });
      return pointOf(f, rig.body, [0, shape.bore, shape.muzzle]);
    };
    const [x, y] = tip({});
    expect(tip({ right: 0.1 })[0]).toBeGreaterThan(x);
    expect(tip({ lift: 0.1 })[1]).toBeLessThan(y);
    expect(tip({ climb: 0.1 })[1]).toBeLessThan(y);
    expect(tip({ swing: 0.1 })[0]).toBeLessThan(x);
    // Falling behind a turn is worth a few pixels: enough to feel, too little to aim by.
    const [bx, by] = tip({ right: SWAY.shift, swing: -SWAY.turn });
    expect(Math.hypot(bx - x, by - y)).toBeGreaterThan(6);
    expect(Math.hypot(bx - x, by - y)).toBeLessThan(844 * 0.04);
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
      expect(meshes).toBe(6 + MAX_CASINGS); // body, action, hand, arm, the flash in two parts, and the casings
      expect(holder).toBeInstanceOf(Group);
    }
  });
});
