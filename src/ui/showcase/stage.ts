// Draws the buildings (blocks.ts) as they fly together and apart. The clip isn't in here: it's a
// video on the page behind this canvas, seen through a hole where the building's screen is. So it
// can come from any server, and blocks still pass in front of it.
import {
  BoxGeometry, Color, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, LinearSRGBColorSpace, Mesh, NoBlending, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector3, WebGLRenderer,
} from 'three';
import { SCREEN, flight, type Build } from './blocks.ts';
import type { Point } from './corners.ts';

/** How long one block's flight is, of the whole building's. */
const FLIGHT = 0.3;

const VERTEX = /* glsl */ `
  attribute vec3 aAt, aSize, aFrom, aSpin, aOut, aColor;
  attribute vec2 aWhen; // its turn, and how it glows (0, 1 or 2 for blinking)
  uniform float built, gone, time;
  varying vec2 vUv;
  varying vec2 vDims;
  varying vec3 vColor;
  varying float vLight;
  mat3 turn(vec3 a) {
    vec3 s = sin(a), c = cos(a);
    return mat3(c.z, s.z, 0., -s.z, c.z, 0., 0., 0., 1.) * mat3(c.y, 0., -s.y, 0., 1., 0., s.y, 0., c.y) * mat3(1., 0., 0., 0., c.x, s.x, 0., -s.x, c.x);
  }
  void main() {
    float t = built * (1. + ${FLIGHT.toFixed(2)}) - aWhen.x;
    float p = clamp(t / ${FLIGHT.toFixed(2)}, 0., 1.);
    float e = 1. - pow(1. - p, 3.);
    float q = clamp(gone * 1.35 - aWhen.x * .35, 0., 1.);
    float off = 1. - e;
    mat3 r = turn(aSpin * off + aSpin * q * 1.6);
    // Lands a touch too big, then settles.
    float land = p * smoothstep(.07, 0., abs(t - ${FLIGHT.toFixed(2)}));
    float size = min(1., p * 5.) * (1. + .1 * land) * (1. - q * q);
    vec3 at = mix(aFrom, aAt, e) + vec3(0., sin(e * 3.1416) * 4., 0.) + aOut * (q * 1.4 + q * q * 2.6) - vec3(0., q * q * 14., 0.);
    vec3 n = r * normal;
    vUv = uv;
    vDims = abs(normal.x) > .5 ? aSize.zy : abs(normal.y) > .5 ? aSize.xz : aSize.xy;
    float shade = .72 + .28 * n.y + .2 * max(n.z, 0.) - .1 * max(-n.x, 0.);
    float lit = aWhen.y > 1.5 ? (fract(time * 1.1 + aAt.x * .13 + aAt.y * .07) < .5 ? 1.1 : .5) : 1.08;
    vColor = aColor * (aWhen.y > .5 ? lit : shade);
    vLight = land * .5 * step(q, 0.);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(at + r * (position * aSize * size), 1.);
  }
`;
const FRAGMENT = /* glsl */ `
  uniform float inkPx;
  varying vec2 vUv;
  varying vec2 vDims;
  varying vec3 vColor;
  varying float vLight;
  void main() {
    // An ink line round every face, as thick on a big block as on a small one.
    vec2 p = vUv * vDims, e = min(p, vDims - p) / max(fwidth(p), 1e-5);
    float ink = 1. - smoothstep(inkPx - .5, inkPx + .5, min(e.x, e.y));
    gl_FragColor = vec4(mix(mix(vColor, vec3(1., .98, .9), vLight), vec3(.02, .016, .06), ink * .85), 1.);
  }
`;
/** Lets the page show through, opening from the middle like an old TV. */
const HOLE = /* glsl */ `
  uniform float open, time;
  varying vec2 vUv;
  void main() {
    float y = abs(vUv.y - .5) * 2., x = abs(vUv.x - .5) * 2.;
    float tall = smoothstep(.35, 1., open), wide = smoothstep(0., .4, open);
    if (y <= max(tall, .012 * wide) && x <= wide) { gl_FragColor = vec4(open < .4 ? vec4(.9, 1., .95, 1.) : vec4(0.)); return; }
    float line = step(.5, fract(vUv.y * 60. - time * 2.)) * .02;
    gl_FragColor = vec4(vec3(.035, .03, .09) + line, 1.);
  }
`;

interface Piece {
  group: Group;
  mesh: InstancedMesh;
  hole: Mesh<PlaneGeometry, ShaderMaterial>;
  build: Build;
  uniforms: { built: { value: number }; gone: { value: number }; time: { value: number }; inkPx: { value: number } };
}

/** Where the building goes: this part of the canvas (CSS px). */
export interface Room {
  x: number;
  y: number;
  w: number;
  h: number;
}

const FOV = 26;

export class Stage {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 1, 1, 400);
  private pieces: Piece[];
  private size = { w: 1, h: 1 };

  constructor(canvas: HTMLCanvasElement, builds: Build[]) {
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.setClearAlpha(0);
    this.pieces = builds.map((b) => this.make(b));
  }

  private make(build: Build): Piece {
    const n = build.blocks.length, plan = flight(build.blocks, build.height), box = new BoxGeometry(1, 1, 1);
    const list = (each: (i: number) => number[], of: number) => new InstancedBufferAttribute(new Float32Array(Array.from({ length: n }, (_, i) => each(i)).flat()), of);
    const color = new Color();
    box.setAttribute('aAt', list((i) => build.blocks[i].at, 3));
    box.setAttribute('aSize', list((i) => build.blocks[i].size, 3));
    box.setAttribute('aFrom', list((i) => plan[i].from, 3));
    box.setAttribute('aSpin', list((i) => plan[i].spin, 3));
    box.setAttribute('aOut', list((i) => plan[i].out, 3));
    // The colours are written as they should look.
    box.setAttribute('aColor', list((i) => color.setHex(build.blocks[i].color, LinearSRGBColorSpace).toArray(), 3));
    box.setAttribute('aWhen', list((i) => [plan[i].delay, { on: 1, blink: 2, off: 0 }[build.blocks[i].glow ?? 'off']], 2));
    const uniforms = { built: { value: 0 }, gone: { value: 0 }, time: { value: 0 }, inkPx: { value: 1 } };
    const mesh = new InstancedMesh(box, new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms }), n);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    const hole = new Mesh(
      new PlaneGeometry(SCREEN.w, SCREEN.h),
      new ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: HOLE, uniforms: { open: { value: 0 }, time: uniforms.time }, blending: NoBlending }),
    );
    hole.position.set(...build.screen);
    hole.renderOrder = 1;
    const group = new Group();
    group.add(mesh, hole);
    this.scene.add(group);
    return { group, mesh, hole, build, uniforms };
  }

  resize(w: number, h: number, room: Room, ratio: number) {
    this.size = { w, h };
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    const wide = Math.max(...this.pieces.map((p) => p.build.width)) + 1, high = Math.max(...this.pieces.map((p) => p.build.height)) + 0.8;
    // Far enough back for the biggest to fit its room, whose middle is where the camera looks.
    const px = Math.min(room.h / high, room.w / wide);
    const away = h / px / 2 / Math.tan((FOV * Math.PI) / 360);
    this.camera.aspect = w / h;
    this.camera.position.set(0, high / 2, away + 1);
    this.camera.lookAt(0, high / 2, 0);
    this.camera.setViewOffset(w, h, w / 2 - (room.x + room.w / 2), h / 2 - (room.y + room.h / 2), w, h);
    this.camera.updateMatrixWorld();
    for (const p of this.pieces) p.uniforms.inkPx.value = 1.1 * ratio;
  }

  /** `yaw` and `pitch` turn building `i`. `open`: how far its screen is on. */
  set(i: number, s: { built: number; gone: number; open: number; yaw: number; pitch: number }) {
    const { group, hole, uniforms } = this.pieces[i];
    group.visible = s.built > 0 && s.gone < 1;
    uniforms.built.value = s.built;
    uniforms.gone.value = s.gone;
    hole.visible = s.built > 0.97 && s.gone === 0;
    hole.material.uniforms.open.value = s.open;
    group.rotation.set(s.pitch, s.yaw, 0);
    group.updateMatrixWorld();
  }

  draw(seconds: number) {
    for (const p of this.pieces) p.uniforms.time.value = seconds;
    this.renderer.render(this.scene, this.camera);
  }

  /** Where the corners of building `i`'s screen are on the canvas (CSS px), clockwise from the top left. */
  corners(i: number): [Point, Point, Point, Point] {
    const { group, build } = this.pieces[i], [x, y, z] = build.screen, { w, h } = SCREEN;
    const at = (sx: number, sy: number): Point => {
      const v = new Vector3(x + (sx * w) / 2, y + (sy * h) / 2, z).applyMatrix4(group.matrixWorld).project(this.camera);
      return [((v.x + 1) / 2) * this.size.w, ((1 - v.y) / 2) * this.size.h];
    };
    return [at(-1, 1), at(1, 1), at(1, -1), at(-1, -1)];
  }

  dispose() {
    for (const { mesh, hole } of this.pieces) for (const m of [mesh, hole]) {
      m.geometry.dispose();
      (m.material as ShaderMaterial).dispose();
    }
    this.renderer.dispose();
  }
}
