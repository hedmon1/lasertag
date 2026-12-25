// The first-person gun in 3D, drawn on a see-through canvas over the camera view. The meshes
// come from mesh.ts, where it sits from layout.ts, and how it moves from pose.ts.
// Loaded on its own (Gun.tsx), so the menus never wait for three.js.
import { Camera, ColorManagement, Group, LinearSRGBColorSpace, Mesh, Scene, Vector3, WebGLRenderer, type ShaderMaterial } from 'three';
import type { GunId } from '../../game/guns.ts';
import type { Box, V2, V3 } from '../gunModel.ts';
import { SHAPES } from '../gunShapes.ts';
import { ARM, HAND, PIVOT, WRIST } from './hand.ts';
import { frameOf, holdOf, project, type Frame } from './layout.ts';
import { boxesGeometry, gunMaterial, toThree } from './mesh.ts';
import { FEEL, MAX_CASINGS, type Pose } from './pose.ts';

// The colours are the Armory's exact colours, so nothing converts them.
ColorManagement.enabled = false;

const NEAR = 0.12;
const FAR = 12;
const YELLOW = '#ffd23e';
const ORANGE = '#ff9a2e';
const WHITE = '#f6f3ff';

/** A blocky star at the muzzle with a tongue of fire down the barrel's line. */
const spikes = (reach: number, half: number, z: number): Box[] => [
  { min: [-reach, -half, z], max: [reach, half, z + 0.08], color: YELLOW },
  { min: [-half, -reach, z], max: [half, reach, z + 0.08], color: YELLOW },
];
const FLASH: Box[] = [
  { min: [-0.2, -0.2, 0], max: [0.2, 0.2, 0.16], color: YELLOW },
  { min: [-0.12, -0.12, 0.16], max: [0.12, 0.12, 0.55], color: YELLOW },
  ...spikes(0.46, 0.075, 0.04),
];
const FLASH_CORE: Box[] = [{ min: [-0.11, -0.11, -0.02], max: [0.11, 0.11, 0], color: WHITE }, ...spikes(0.3, 0.05, -0.02).map((b) => ({ ...b, color: ORANGE }))];

const casingBox = (color: string): Box[] => [{ min: [-0.025, -0.025, -0.05], max: [0.025, 0.025, 0.05], color }];

const v3 = (v: V3) => new Vector3(...toThree(v));

/** One gun in the hand, put together and held in place, ready to draw. */
export interface Rig {
  /** Where the gun is held. */
  holder: Group;
  /** Everything that moves the gun turns this about the hand. */
  gun: Group;
  body: Mesh;
  action: Mesh;
  flash: Group;
  /** Enough for a burst; the ones in the air are shown. */
  casings: Mesh[];
}

export function buildRig(id: GunId, material: ShaderMaterial, glow: ShaderMaterial): Rig {
  const shape = SHAPES[id];
  const mesh = (boxes: Box[], m = material) => new Mesh(boxesGeometry(boxes), m);
  const body = mesh(shape.body), action = mesh(shape.action);

  const flash = new Group();
  const core = mesh(FLASH_CORE, glow);
  core.rotation.z = Math.PI / 4;
  flash.add(mesh(FLASH, glow), core);
  flash.position.copy(v3([0, shape.bore, shape.muzzle]));
  flash.scale.setScalar(FEEL[id].flash);
  flash.visible = false;

  const spent = boxesGeometry(casingBox(id === 'boomstick' ? '#ff4d4d' : YELLOW));
  const casings = Array.from({ length: MAX_CASINGS }, () => {
    const casing = new Mesh(spent, material);
    if (id === 'boomstick') casing.scale.setScalar(1.7);
    casing.visible = false;
    return casing;
  });

  const arm = mesh(ARM);
  arm.position.copy(v3(WRIST));
  arm.rotation.set(0.45, 0.35, 0, 'YXZ');

  // `gun` turns about the hand, so everything in it hangs off that point.
  const all = new Group();
  all.position.copy(v3(PIVOT)).negate();
  all.add(body, action, mesh(HAND), arm, flash, ...casings);
  const gun = new Group();
  gun.position.copy(v3(PIVOT));
  gun.add(all);

  const h = holdOf(shape);
  const holder = new Group();
  holder.position.copy(v3(h.at));
  holder.rotation.set(h.pitch, h.yaw, h.roll, 'YXZ');
  holder.add(gun);
  return { holder, gun, body, action, flash, casings };
}

/** Moves the gun and its parts into a pose. */
export function poseRig(id: GunId, rig: Rig, p: Pose) {
  const { ejection, travel } = SHAPES[id];
  const { holder, gun, action, flash, casings } = rig;
  holder.visible = !p.hidden;
  gun.position.copy(v3(PIVOT)).add(new Vector3(p.right, p.lift, p.back));
  gun.rotation.set(p.climb, p.swing, p.tip, 'YXZ');
  action.position.copy(v3(travel)).multiplyScalar(p.action);
  flash.visible = p.flash !== null;
  flash.rotation.z = p.flash ?? 0;
  casings.forEach((casing, i) => {
    const thrown = p.casings[i];
    casing.visible = !!thrown;
    if (!thrown) return;
    // Up and to the right, tumbling.
    const { t, side } = thrown;
    const [x, y, z] = ejection;
    casing.position.copy(v3([x + (1.5 + 0.3 * side) * t, y + (1.9 - 0.2 * side) * t - 4.5 * t * t, z - (0.3 + 0.4 * side) * t]));
    casing.rotation.set((9 + 3 * side) * t, 14 * t, 6 * t);
  });
}

export class ViewModel {
  id: GunId | null = null;
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new Camera();
  private material = gunMaterial();
  private glow = gunMaterial();
  private rig: Rig | null = null;
  private frame: Frame = frameOf(1, 1, 1);

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.glow.uniforms.flash.value = 0.6;
  }

  setGun(id: GunId) {
    if (id === this.id) return;
    this.clear();
    this.id = id;
    this.rig = buildRig(id, this.material, this.glow);
    this.scene.add(this.rig.holder);
  }

  /**
   * The canvas covers one corner of the screen: its place and size, the screen's size, and how
   * far down the gun rests (all in CSS pixels).
   */
  resize(canvas: { x: number; y: number; w: number; h: number }, screen: { w: number; h: number }, rest: number, ratio: number) {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(canvas.w, canvas.h, false);
    this.material.uniforms.inkPx.value = this.glow.uniforms.inkPx.value = 1.4 * ratio;
    const { f, cx, cy } = (this.frame = frameOf(screen.w, screen.h, rest));
    const k = NEAR / f;
    this.camera.projectionMatrix.makePerspective((canvas.x - cx) * k, (canvas.x + canvas.w - cx) * k, (cy - canvas.y) * k, (cy - canvas.y - canvas.h) * k, NEAR, FAR);
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  }

  draw(p: Pose) {
    if (!this.id || !this.rig) return;
    poseRig(this.id, this.rig, p);
    // The flash lights up the gun behind it.
    this.material.uniforms.flash.value = p.flash === null ? 0 : 0.3;
    this.renderer.render(this.scene, this.camera);
  }

  /** Where the end of the barrel is on the screen, for the tracer. */
  muzzle(): V2 {
    if (!this.rig) return [this.frame.cx, this.frame.cy];
    const p = this.rig.flash.getWorldPosition(new Vector3());
    return project(this.frame, [p.x, p.y, -p.z]);
  }

  private clear() {
    this.rig?.holder.traverse((o) => o instanceof Mesh && o.geometry.dispose());
    this.rig?.holder.removeFromParent();
    this.rig = null;
  }

  dispose() {
    this.clear();
    this.material.dispose();
    this.glow.dispose();
    this.renderer.dispose();
    // Browsers allow only a few 3D contexts at once, and the AI needs one too.
    this.renderer.forceContextLoss();
  }
}
