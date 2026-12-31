// The example replays under the home page, for when nobody has posted one: three little block
// scenes, filmed like a phone would, and then turned into clips by the game's own replay maker.
// Drawn by scripts/build-examples.mjs in Chrome; the game never loads this.
import {
  BoxGeometry, Color, DirectionalLight, Fog, Group, HemisphereLight, Mesh, MeshLambertMaterial, PCFShadowMap, PerspectiveCamera, PointLight, Scene, Vector3, WebGLRenderer,
} from 'three';
import type { GunId } from '../src/game/guns.ts';
import type { Footage, Kill } from '../src/replay/kill.ts';
import { compose } from '../src/replay/compose.ts';
import { H264 } from '../src/replay/recorder.ts';
import { CLIP } from '../src/replay/timeline.ts';
import type { SoundName } from '../src/ui/sound.ts';

const { width: W, height: H } = CLIP;
/** When the last shot is fired, and how much is filmed (ms). */
const KILL = 2700, LONG = 3400;

type Box = [x: number, y: number, z: number, w: number, h: number, d: number, color: number];
interface Take {
  by: string;
  target: string;
  gun: GunId;
  head: boolean;
  caption: string;
  metres: number;
  /** When it was fired, and whether it hit. The kill comes after these. */
  shots: [at: number, hit: boolean][];
  sky: number;
  sun: [color: number, power: number, x: number, y: number, z: number];
  fill: [sky: number, ground: number, power: number];
  lamps?: [x: number, y: number, z: number, color: number, power: number][];
  world: Box[];
  shirt: number;
  trousers: number;
  hair: number;
  skin: number;
  /** Where they are after `s` seconds, seen from the phone at 0, 0. */
  path: (s: number) => [x: number, z: number];
}

const row = (n: number, at: (i: number) => Box) => Array.from({ length: n }, (_, i) => at(i));
const tree = (x: number, z: number, leaf: number, tall = 1): Box[] => [
  [x, 0.9 * tall, z, 0.45, 1.8 * tall, 0.45, 0x6b4526],
  [x, 2.5 * tall, z, 2.1, 1.3, 2.1, leaf],
  [x + 0.2, 3.5 * tall, z - 0.1, 1.4, 1, 1.4, leaf],
  [x - 0.8, 2.1 * tall, z + 0.6, 0.9, 0.7, 0.9, leaf],
];

const TAKES: Take[] = [
  {
    by: 'Maya', target: 'Leo', gun: 'blip', head: false, caption: 'Never fired back', metres: 7,
    shots: [[1000, true], [1560, false], [2100, true]],
    sky: 0x8fd3ff, sun: [0xfff2d0, 3.2, 5, 9, 4], fill: [0xbfe4ff, 0x5c8a3c, 1.7],
    // A back garden.
    world: [
      [0, -0.1, -8, 40, 0.2, 40, 0x6cbb45],
      ...row(26, (i): Box => [-10 + (i % 7) * 3.2 + (i % 3), 0.02, -1 - Math.floor(i / 7) * 3.4 - (i % 2), 1.3, 0.05, 1.1, i % 2 ? 0x7cca52 : 0x5fac3b]),
      ...row(24, (i): Box => [-11.5 + i, 0.9, -13, 0.86, 1.8 + (i % 2) * 0.12, 0.14, i % 2 ? 0xc99a63 : 0xbd8d57]),
      [0, 1.3, -12.9, 24, 0.16, 0.1, 0x9d7343],
      // The house.
      [-7.2, 2.4, -10.5, 5, 4.8, 3, 0xf2dcc0], [-7.2, 5.2, -10.5, 5.6, 0.9, 3.6, 0xb5493c], [-7.2, 5.9, -10.5, 4, 0.7, 2.6, 0xa03e33],
      [-6.2, 1.1, -8.95, 1.1, 2.2, 0.1, 0x3d6fb0], [-8.4, 1.9, -8.95, 1.2, 1.2, 0.1, 0x9be0ff], [-8.4, 1.25, -8.85, 1.5, 0.14, 0.2, 0xffffff],
      ...tree(4.8, -10.5, 0x3f9a3a, 1.2), ...tree(8.6, -8, 0x55ad42), ...tree(-3.2, -12, 0x4aa53e, 0.9),
      // A paddling pool and a ball.
      [3.4, 0.2, -6.6, 2.4, 0.4, 2, 0x2f7fd8], [3.4, 0.38, -6.6, 2, 0.1, 1.6, 0x7fdcff], [-2.8, 0.22, -4.4, 0.44, 0.44, 0.44, 0xff4d4d],
    ],
    shirt: 0xff8a1f, trousers: 0x2f4f8f, hair: 0x3a2416, skin: 0xe0a87c,
    path: (s) => [3.4 - s * 1.55 + Math.sin(s * 1.5) * 0.2, -7.4 + s * 0.35],
  },
  {
    by: 'Sam', target: 'Priya', gun: 'boomstick', head: false, caption: 'Lasted 6 seconds', metres: 4,
    shots: [[1500, true]],
    sky: 0x1c1733, sun: [0x8fa8ff, 0.9, -4, 7, 3], fill: [0x8a7cc8, 0x4a3350, 1.5],
    lamps: [[2.3, 2.1, -5.4, 0xffc36b, 26], [-2.6, 1.5, -5.8, 0x3fd8ff, 12]],
    // A living room at night.
    world: [
      [0, -0.1, -4, 14, 0.2, 14, 0xa9714a], ...row(14, (i): Box => [-6.5 + i, 0.005, -4, 0.05, 0.02, 14, 0x8c5a38]),
      [0, 2, -7, 14, 4.2, 0.2, 0x5d4f94], [-4.4, 2, -4, 0.2, 4.2, 8, 0x54478a], [4.4, 2, -4, 0.2, 4.2, 8, 0x54478a], [0, 0.14, -6.85, 14, 0.28, 0.14, 0xe9e6fb],
      [0.2, 0.02, -4.4, 3.8, 0.04, 2.6, 0xc23a62], [0.2, 0.03, -4.4, 3.2, 0.04, 2, 0xe06587],
      // The sofa.
      [1.9, 0.42, -6.1, 2.9, 0.5, 1, 0x2f8f83], [1.9, 0.95, -6.5, 2.9, 0.75, 0.3, 0x2a8076], [0.35, 0.68, -6.1, 0.3, 0.5, 1, 0x2a8076], [3.45, 0.68, -6.1, 0.3, 0.5, 1, 0x2a8076], [1.3, 0.85, -6.1, 0.5, 0.45, 0.2, 0xffd23e],
      // The TV, the window, the lamp and the shelf.
      [-2.6, 0.35, -6.4, 2.2, 0.6, 0.6, 0x6b4526], [-2.6, 1.35, -6.5, 2, 1.2, 0.1, 0x101018], [-2.6, 1.35, -6.44, 1.85, 1.05, 0.04, 0x35c8ee],
      [0, 2.5, -6.86, 1.7, 1.5, 0.08, 0xe9e6fb], [0, 2.5, -6.8, 1.5, 1.3, 0.06, 0x141a44], [0.35, 2.8, -6.76, 0.32, 0.32, 0.04, 0xfff6c8], [0, 2.5, -6.75, 0.07, 1.3, 0.05, 0xe9e6fb],
      [3.8, 1, -5.6, 0.1, 2, 0.1, 0x2a2438], [3.8, 2.1, -5.6, 0.6, 0.55, 0.6, 0xffdf9a],
      [-4.1, 1.6, -4.4, 0.4, 0.08, 1.8, 0x6b4526], ...row(6, (i): Box => [-4.1, 1.85, -5.1 + i * 0.24, 0.3, 0.42 + (i % 3) * 0.06, 0.16, [0xff4d4d, 0xffd23e, 0x26e0ff, 0xc6ff3a, 0xff3d8b, 0xe9e6fb][i]]),
    ],
    shirt: 0x7ee04a, trousers: 0x33304f, hair: 0x17121f, skin: 0xb9794f,
    path: (s) => [-2.3 + s * 1.05, -5 + Math.sin(s * 1.4) * 0.5],
  },
  {
    by: 'Jordan', target: 'Alex', gun: 'longshot', head: true, caption: 'Got you from 12 m', metres: 12,
    shots: [[1050, false]],
    sky: 0xffb27a, sun: [0xffb066, 3, -7, 5, 2], fill: [0xffc9a3, 0x7a5a7c, 1.5],
    // A court in the park at sunset.
    world: [
      [0, -0.1, -10, 50, 0.2, 46, 0x6a7f52], [0, 0, -8, 13, 0.06, 15, 0xc2593f], [0, 0.03, -8, 0.12, 0.04, 15, 0xffe9d6], [0, 0.03, -10, 5, 0.04, 0.12, 0xffe9d6], [-2.5, 0.03, -12.6, 0.12, 0.04, 5.2, 0xffe9d6], [2.5, 0.03, -12.6, 0.12, 0.04, 5.2, 0xffe9d6],
      // The hoop.
      [2.9, 1.8, -15.2, 0.22, 3.6, 0.22, 0x3d3a5c], [2.9, 3.6, -14.8, 2, 1.3, 0.12, 0xffffff], [2.9, 3.35, -14.7, 0.7, 0.5, 0.06, 0xff4d4d], [2.9, 3, -14.3, 0.7, 0.08, 0.7, 0xff6a3d],
      // The fence and what's behind it.
      ...row(17, (i): Box => [-12 + i * 1.5, 1.5, -17, 0.1, 3, 0.1, 0x4b4870]), [0, 2.95, -17, 24, 0.08, 0.08, 0x4b4870], [0, 1.5, -17, 24, 0.06, 0.06, 0x4b4870], [0, 0.4, -17, 24, 0.06, 0.06, 0x4b4870],
      ...row(9, (i): Box => [-13 + i * 3.4, 2 + ((i * 7) % 5), -30, 3, 4 + ((i * 7) % 5) * 2, 3, i % 2 ? 0xa15c7e : 0x8a4f78]),
      ...tree(-7.6, -13.4, 0xd9702e, 1.3), ...tree(7.8, -11.5, 0xe08a35, 1.1), ...tree(-5.4, -19.4, 0xc55d2c, 1.5),
      // A bench.
      [-5.2, 0.5, -10.4, 0.6, 0.1, 2.2, 0x8a5a33], [-5.5, 0.9, -10.4, 0.1, 0.6, 2.2, 0x8a5a33], [-5.2, 0.25, -11.3, 0.5, 0.5, 0.1, 0x3d3a5c], [-5.2, 0.25, -9.5, 0.5, 0.5, 0.1, 0x3d3a5c],
    ],
    shirt: 0x3f6bff, trousers: 0xe9e6fb, hair: 0x7a4a1f, skin: 0xf0c39c,
    path: (s) => [-2.9 + s * 1.15, -8.8 + Math.cos(s * 1.1) * 0.4],
  },
];

const box = (parent: Group | Scene, [x, y, z, w, h, d, color]: Box) => {
  const m = new Mesh(new BoxGeometry(w, h, d), new MeshLambertMaterial({ color }));
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
};

/** A block person, 1.75 m, with joints at the hips, shoulders and neck. */
function person(t: Take) {
  const body = new Group(), hips = new Group();
  body.add(hips);
  hips.position.y = 0.76;
  box(hips, [0, 0.33, 0, 0.5, 0.66, 0.28, t.shirt]);
  box(hips, [0, 0.03, 0, 0.51, 0.1, 0.29, 0x17121f]);
  const joint = (x: number, y: number, z = 0) => {
    const g = new Group();
    g.position.set(x, y, z);
    hips.add(g);
    return g;
  };
  const head = joint(0, 0.68);
  box(head, [0, 0.22, 0, 0.42, 0.42, 0.42, t.skin]);
  box(head, [0, 0.42, -0.02, 0.46, 0.12, 0.46, t.hair]);
  box(head, [0, 0.28, -0.2, 0.46, 0.26, 0.08, t.hair]);
  for (const s of [-1, 1]) box(head, [s * 0.1, 0.23, 0.215, 0.07, 0.08, 0.01, 0x17121f]);
  const mouth = box(head, [0, 0.1, 0.215, 0.12, 0.03, 0.01, 0x7a2f2f]);
  const limbs = [-1, 1].map((s) => {
    const arm = joint(s * 0.34, 0.6), leg = joint(s * 0.13, 0);
    box(arm, [0, -0.12, 0, 0.17, 0.28, 0.2, t.shirt]);
    box(arm, [0, -0.42, 0, 0.15, 0.34, 0.17, t.skin]);
    box(leg, [0, -0.34, 0, 0.21, 0.7, 0.24, t.trousers]);
    box(leg, [0, -0.71, 0.05, 0.22, 0.12, 0.34, 0xf3f0ff]);
    return { arm, leg };
  });
  // Their phone.
  box(limbs[1].arm, [0, -0.62, 0.06, 0.09, 0.2, 0.03, 0x101018]);
  return { body, hips, head, mouth, limbs };
}

const ease = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

async function film(t: Take): Promise<{ footage: Footage; area: Kill['area'] }> {
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene(), camera = new PerspectiveCamera(46, W / H, 0.1, 80);
  scene.background = new Color(t.sky);
  scene.fog = new Fog(t.sky, 16, 46);
  scene.add(new HemisphereLight(...t.fill));
  const [color, power, x, y, z] = t.sun, sun = new DirectionalLight(color, power);
  sun.position.set(x, y, z - 7);
  sun.target.position.set(0, 0, -7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, far: 40 });
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  for (const [lx, ly, lz, c, p] of t.lamps ?? []) {
    const l = new PointLight(c, p, 9);
    l.position.set(lx, ly, lz);
    scene.add(l);
  }
  for (const b of t.world) box(scene, b);
  const them = person(t);
  scene.add(them.body);

  const chunks: Footage['chunks'] = [];
  let config: VideoDecoderConfig | undefined;
  const encoder = new VideoEncoder({
    output: (data, meta) => {
      config ??= meta?.decoderConfig;
      chunks.push({ at: data.timestamp / 1000, key: data.type === 'key', data });
    },
    error: (e) => { throw e; },
  });
  encoder.configure({ codec: H264, width: W, height: H, bitrate: 12_000_000, framerate: 30, avc: { format: 'avc' } });

  const fired = [...t.shots.map(([at]) => at), KILL], look = new Vector3(), top = new Vector3(), foot = new Vector3();
  const place = (ms: number) => {
    // They stop dead when it gets them.
    const s = Math.min(ms, KILL + 90) / 1000, [px, pz] = t.path(s), [nx, nz] = t.path(s + 0.05);
    const run = s * 11, hurt = ease((ms - KILL - 60) / 420), flinch = Math.max(0, ...t.shots.filter(([, hit]) => hit).map(([at]) => (ms > at + 40 ? Math.exp(-(ms - at - 40) / 130) : 0)));
    them.body.position.set(px, Math.abs(Math.sin(run)) * 0.05 * (1 - hurt), pz);
    // Running sideways, but watching you.
    const heading = Math.atan2(nx - px, nz - pz), toMe = Math.atan2(-px, -pz);
    them.body.rotation.y = heading * 0.45 * (1 - hurt) + toMe * (0.55 + 0.45 * hurt);
    them.hips.rotation.set(-0.5 * hurt - 0.22 * flinch, 0, 0.12 * hurt);
    them.hips.position.y = 0.76 - 0.16 * hurt;
    them.hips.position.z = -0.3 * hurt;
    them.head.rotation.set(-0.35 * hurt - 0.3 * flinch, 0, 0);
    them.mouth.scale.set(1, 1 + 4 * Math.max(hurt, flinch), 1);
    them.limbs.forEach(({ arm, leg }, i) => {
      const side = i ? 1 : -1, swing = Math.sin(run) * side * 0.85 * (1 - hurt);
      leg.rotation.x = -swing + hurt * (i ? -0.75 : -0.35);
      // One arm holds the phone up at you. Both fly up at the end.
      arm.rotation.set((i ? -1.35 : swing) * (1 - hurt) - 2.7 * hurt, 0, side * (0.1 + 0.55 * hurt));
    });
    scene.updateMatrixWorld();

    // A hand-held phone: it wanders, and it's on them when it counts.
    const away = Math.min(...fired.map((at) => Math.abs(ms - at + 40))), miss = t.shots.some(([at, hit]) => !hit && Math.abs(ms - at) < 260);
    const loose = 0.05 + 0.5 * ease((away - 90) / 420), [ax, az] = t.path(Math.min(s, KILL / 1000) - 0.07 * loose);
    look.set(
      ax + Math.sin(ms / 310) * 0.5 * loose + (miss ? 0.62 : 0),
      (t.head ? 1.62 : 1.12) + Math.sin(ms / 230 + 1) * 0.32 * loose - 0.05 * hurt,
      az,
    );
    // Closer than it says, or they'd be a few pixels on a small screen.
    camera.position.set(Math.sin(ms / 700) * 0.05, 1.5 + Math.sin(ms / 420) * 0.03, 0);
    camera.fov = t.metres > 10 ? 30 : t.metres > 5 ? 36 : 46;
    camera.updateProjectionMatrix();
    camera.lookAt(look);
    camera.rotateZ(Math.sin(ms / 520) * 0.018);
    // The kick of each shot.
    const kick = Math.max(0, ...fired.map((at) => (ms >= at ? Math.exp(-(ms - at) / 70) : 0)));
    camera.rotateX(kick * 0.02);
    camera.updateMatrixWorld();
  };

  for (let i = 0; i * (1000 / 30) <= LONG; i++) {
    const ms = i * (1000 / 30);
    place(ms);
    renderer.render(scene, camera);
    const frame = new VideoFrame(canvas, { timestamp: Math.round(ms * 1000) });
    encoder.encode(frame, { keyFrame: i % 15 === 0 });
    frame.close();
    if (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 15));
  }
  place(KILL);
  top.set(them.body.position.x, 1.85, them.body.position.z).project(camera);
  foot.set(them.body.position.x, 0, them.body.position.z).project(camera);
  const [y0, y1] = [(1 - top.y) / 2, (1 - foot.y) / 2], h = y1 - y0, w = (h * 0.45 * H) / W;
  const area = { x: (top.x + 1) / 2 - w / 2, y: y0, w, h };
  await encoder.flush();
  encoder.close();
  renderer.dispose();
  return { footage: { config: config!, chunks }, area };
}

export async function killOf(n: number): Promise<Kill & { footage: Footage }> {
  const t = TAKES[n], { footage, area } = await film(t);
  const all: [number, boolean][] = [...t.shots, [KILL, true]];
  return {
    id: `example-${n}`, round: '', at: KILL, when: 0, by: t.by, target: t.target, via: 'gun', gun: t.gun, head: t.head, distanceM: t.metres, area, captions: [t.caption], photo: null,
    footage, portrait: null,
    gunEvents: [{ kind: 'hold', at: -2000, on: true }, ...all.map(([at]) => ({ kind: 'shot' as const, at, last: false }))],
    hits: all.filter(([, hit]) => hit).map(([at], i, l) => ({ at, head: t.head && i === l.length - 1 })),
    aims: [{ at: 0, lock: 'body' }],
    sounds: all.map(([at]) => ({ at, name: `gunshot:${t.gun}` as SoundName })),
  };
}

/** The finished clip, as text (base64), to get it out of the browser. */
async function clip(n: number): Promise<string> {
  const kill = await killOf(n);
  const file = await compose(kill, { final: false, caption: kill.captions[0], signal: new AbortController().signal, onProgress: () => {} });
  const bytes = new Uint8Array(await file.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

(window as unknown as { __example: typeof clip }).__example = clip;
