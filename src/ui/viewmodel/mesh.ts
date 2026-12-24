// Turns boxes (gunShapes.ts, hand.ts) into one three.js mesh per moving part. Gun space is x
// right, y up, z forward; three.js looks down -z, so z flips here and nowhere else.
import { BufferAttribute, BufferGeometry, Color, ShaderMaterial, Vector3 } from 'three';
import { FACES, NORMALS, facePoint, type Box, type V3 } from '../gunModel.ts';

export const toThree = ([x, y, z]: V3): V3 => [x, y, -z];

/** How far each decal floats off what's under it, so the two never flicker into each other. */
const LIFT = 0.003;

export function boxesGeometry(boxes: Box[]): BufferGeometry {
  const position: number[] = [], normal: number[] = [], color: number[] = [], edge: number[] = [], kind: number[] = [], index: number[] = [];
  const quad = (b: Box, face: (typeof FACES)[number], u: [number, number], v: [number, number], hex: string, k: [ink: number, glow: number], lift: number) => {
    const n = NORMALS[face];
    const c = new Color(hex);
    const at = position.length / 3;
    for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const p = facePoint(b, face, u[i], v[j]).map((x, a) => x + n[a] * lift) as V3;
      position.push(...toThree(p));
      normal.push(...toThree(n));
      color.push(c.r, c.g, c.b);
      edge.push(i, j);
      kind.push(...k);
    }
    // Corners must run anticlockwise seen from outside. They do on the ends, not on the sides.
    if (face === 'back' || face === 'front') index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    else index.push(at, at + 2, at + 1, at, at + 3, at + 2);
  };
  for (const b of boxes) {
    for (const face of FACES) {
      quad(b, face, [0, 1], [0, 1], b.color, [1, 0], 0);
      // Later decals sit on top of earlier ones.
      (b.decals ?? []).filter((d) => d.face === face).forEach((d, i) => quad(b, face, d.u, d.v, d.color, [0, d.glow ? 1 : 0], LIFT * (i + 1)));
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  g.setAttribute('edge', new BufferAttribute(new Float32Array(edge), 2));
  g.setAttribute('kind', new BufferAttribute(new Float32Array(kind), 2));
  g.setIndex(index);
  return g;
}

/**
 * Flat shading with one light, glowing parts unlit, and an ink line of the same width around
 * every face however near it is, like the drawings in the Armory.
 */
export function gunMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      light: { value: new Vector3(-0.45, 0.8, 0.4).normalize() },
      ink: { value: new Color('#05040f') },
      inkPx: { value: 1.5 },
      /** The muzzle flash lights up everything for a moment. */
      flash: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute vec2 edge;
      attribute vec2 kind;
      uniform vec3 light;
      uniform float flash;
      varying vec3 vColor;
      varying vec2 vEdge;
      varying float vInk;
      void main() {
        float lit = 0.56 + 0.44 * max(0.0, dot(normalize(normalMatrix * normal), light));
        vColor = color * mix(lit + flash, 1.0, kind.y);
        vEdge = edge;
        vInk = kind.x;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 ink;
      uniform float inkPx;
      varying vec3 vColor;
      varying vec2 vEdge;
      varying float vInk;
      void main() {
        vec2 px = min(vEdge, 1.0 - vEdge) / max(fwidth(vEdge), 1e-5);
        float line = vInk * (1.0 - smoothstep(inkPx - 0.5, inkPx + 0.5, min(px.x, px.y)));
        gl_FragColor = vec4(mix(vColor, ink, line), 1.0);
      }`,
  });
}
