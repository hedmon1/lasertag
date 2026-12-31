// The three things that build themselves under the home page, as lists of blocks: an arcade
// cabinet, a tower with a billboard, and a castle gate. Each has the same upright screen in it, for
// a clip. Pure, unit tested; stage.ts draws them.

export interface Block {
  /** Its middle, and its size. x is right, y is up from the ground, z is towards you. */
  at: [x: number, y: number, z: number];
  size: [w: number, h: number, d: number];
  color: number;
  /** Bright whatever the light, and blinking or not. */
  glow?: 'on' | 'blink';
}

export interface Build {
  blocks: Block[];
  /** The middle of the screen. It's SCREEN big and faces you. */
  screen: [x: number, y: number, z: number];
  /** How wide and high it all is. */
  width: number;
  height: number;
}

/** 9:16, like the clips. */
export const SCREEN = { w: 9, h: 16 };

const INK = 0x0d0b24, NIGHT = 0x1b1840, INDIGO = 0x2b2752, PLUM = 0x3b3570, LILAC = 0x6a62b0, PAPER = 0xe9e6fb;
const LIME = 0xc6ff3a, CYAN = 0x26e0ff, MAGENTA = 0xff3d8b, YELLOW = 0xffd23e, RED = 0xff4d4d, PURPLE = 0x8a3ffc, DIM = 0x5a4a14;

/** 5 high, and what goes above the screen: the clip's place, or a crosshair. */
const SIGNS = {
  1: ['.#.', '##.', '.#.', '.#.', '###'],
  2: ['###', '..#', '###', '#..', '###'],
  3: ['###', '..#', '.##', '..#', '###'],
  aim: ['..#..', '..#..', '##.##', '..#..', '..#..'],
} as const;
export type Sign = keyof typeof SIGNS;

/** The same every time: a building doesn't change between visits. */
function dice(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Paint = number | ((column: number, row: number, columns: number, rows: number) => number | { color: number; glow: Block['glow'] } | null);

class Mason {
  blocks: Block[] = [];

  one(x: number, y: number, z: number, w: number, h: number, d: number, color: number, glow?: Block['glow']) {
    this.blocks.push({ at: [x, y, z], size: [w, h, d], color, ...(glow && { glow }) });
  }

  /**
   * Fills a box (its left, bottom, back corner and its size) with bricks of about this size. Every
   * other row starts half a brick in when `bond` is set. Paint can leave a brick out.
   */
  fill([x, y, z]: [number, number, number], [w, h, d]: [number, number, number], [bw, bh, bd]: [number, number, number], paint: Paint, bond = false) {
    const rows = Math.max(1, Math.round(h / bh)), deep = Math.max(1, Math.round(d / bd)), across = Math.max(1, Math.round(w / bw));
    const [rh, dd, cw] = [h / rows, d / deep, w / across];
    for (let r = 0; r < rows; r++) {
      const cuts = bond && r % 2 && across > 1 ? [0, ...Array.from({ length: across }, (_, i) => (i + 0.5) * cw), w] : Array.from({ length: across + 1 }, (_, i) => i * cw);
      for (let k = 0; k < deep; k++) {
        for (let c = 0; c + 1 < cuts.length; c++) {
          const p = typeof paint === 'number' ? paint : paint(c, r, cuts.length - 1, rows);
          if (p === null) continue;
          const { color, glow } = typeof p === 'number' ? { color: p, glow: undefined } : p;
          this.one(x + (cuts[c] + cuts[c + 1]) / 2, y + (r + 0.5) * rh, z + (k + 0.5) * dd, cuts[c + 1] - cuts[c], rh, dd, color, glow);
        }
      }
    }
  }

  /** A sign in small lit cubes, its middle at x and y. */
  sign(what: Sign, x: number, y: number, z: number, cube: number, color: number) {
    const rows = SIGNS[what], w = rows[0].length;
    rows.forEach((row, r) => [...row].forEach((c, i) => c === '#' && this.one(x + (i - (w - 1) / 2) * cube, y + (2 - r) * cube, z, cube, cube, cube * 0.8, color, 'on')));
  }

  /** Behind the screen: what's left of it when it all flies apart. */
  back(y: number, z: number) {
    this.fill([-SCREEN.w / 2, y, z - 1], [SCREEN.w, SCREEN.h, 0.9], [3, 2, 1], (c, r) => ((c + r) % 2 ? INK : 0x131130));
  }

  done(y: number, z: number): Build {
    const xs = this.blocks.flatMap((b) => [b.at[0] - b.size[0] / 2, b.at[0] + b.size[0] / 2]), tops = this.blocks.map((b) => b.at[1] + b.size[1] / 2);
    return { blocks: this.blocks, screen: [0, y + SCREEN.h / 2, z], width: 2 * Math.max(...xs.map(Math.abs)), height: Math.max(...tops) };
  }
}

/** An arcade cabinet: buttons and a stick under the screen, lights and the sign over it. */
export function cabinet(sign: Sign): Build {
  const m = new Mason(), y = 5.5, z = 1;
  m.fill([-6.5, 0, -6], [13, 0.8, 9], [2.6, 0.8, 3], INK);
  // The front under the controls, with a coin door.
  m.fill([-5.5, 0.8, 0.4], [11, 3.2, 1], [1, 0.8, 1], (c, r) => (c >= 4 && c <= 6 && r < 3 ? (c === 5 && r === 1 ? { color: RED, glow: 'blink' } : INDIGO) : r === 3 ? MAGENTA : PURPLE), true);
  // The controls stick out.
  m.fill([-6, 4, 0.4], [12, 1.1, 3.6], [1.5, 1.1, 1.2], (c) => (c % 2 ? NIGHT : INDIGO));
  m.one(-3.6, 5.3, 2.4, 1.3, 0.4, 1.3, INK);
  m.one(-3.6, 6.1, 2.4, 0.35, 1.4, 0.35, PAPER);
  m.one(-3.6, 7.1, 2.4, 1, 1, 1, RED);
  [LIME, CYAN, YELLOW, MAGENTA].forEach((color, i) => m.one(0.4 + i * 1.35, 5.35, 1.9 + (i % 2) * 0.9, 0.95, 0.55, 0.95, color, 'on'));
  // The sides, with a bright edge down the front.
  for (const s of [-1, 1]) {
    m.fill([s * 5.6 - 0.75, 0.8, -6], [1.5, 24.2, 6.6], [1.5, 1.1, 2.2], (_, r) => (r % 6 === 3 ? MAGENTA : r % 6 === 4 ? YELLOW : r % 2 ? PURPLE : 0x7a35e0));
    m.fill([s * 5.6 - 0.75, 5.2, 0.6], [1.5, 17.2, 1.3], [1.5, 1, 1.3], (_, r) => (r % 2 ? LIME : 0xa6dc26));
  }
  m.back(y, z - 0.6);
  m.fill([-5, y - 0.45, z - 0.5], [10, 0.45, 1], [1, 0.45, 1], INK);
  // The lit sign on top.
  m.fill([-6.5, 21.9, -2], [13, 0.8, 4.4], [1, 0.8, 4.4], (c) => ({ color: c % 2 ? YELLOW : DIM, glow: c % 2 ? 'blink' : undefined }));
  m.fill([-6.5, 22.7, -2], [13, 4, 3.6], [1.3, 1, 3.6], (c, r) => ((c + r) % 2 ? 0x2c1f78 : 0x352690), true);
  m.fill([-6.5, 26.7, -2], [13, 0.8, 4.4], [1, 0.8, 4.4], (c) => ({ color: c % 2 ? DIM : YELLOW, glow: c % 2 ? undefined : 'blink' }));
  m.sign(sign, 0, 24.7, 1.9, 0.66, LIME);
  for (const s of [-1, 1]) m.one(s * 4, 24.7, 1.8, 1.4, 1.4, 0.5, s < 0 ? CYAN : MAGENTA, 'on');
  return m.done(y, z);
}

/** A tower with its windows lit, and the screen hung on the front as a billboard. */
export function tower(sign: Sign): Build {
  const m = new Mason(), rnd = dice(7), y = 3.6, z = 0.9;
  const lights = (dark: number, lit: number): Paint => (c, r) => (c % 2 === 0 || r % 2 === 0 ? dark : rnd() < 0.62 ? { color: rnd() < 0.25 ? CYAN : lit, glow: rnd() < 0.12 ? 'blink' : 'on' } : INK);
  m.fill([-8, 0, -7], [16, 0.7, 9.4], [2, 0.7, 2.35], (c) => (c % 2 ? INDIGO : NIGHT));
  m.fill([-6, 0.7, -6], [12, 20.5, 6], [1.2, 1.02, 3], lights(PLUM, YELLOW));
  // Lower buildings either side.
  m.fill([-8, 0.7, -5], [2, 8.5, 5], [1, 0.95, 2.5], lights(0x23406b, YELLOW));
  m.fill([6, 0.7, -5], [2, 12, 5], [1, 0.95, 2.5], lights(0x5b2458, YELLOW));
  // The billboard: a frame with lamps.
  m.back(y, z);
  m.fill([-5.4, y - 0.9, z - 0.8], [10.8, 0.9, 1.1], [0.9, 0.9, 1.1], (c) => (c % 2 ? MAGENTA : 0xd42a72));
  m.fill([-5.4, y + 16, z - 0.8], [10.8, 0.9, 1.1], [0.9, 0.9, 1.1], (c) => (c % 2 ? MAGENTA : 0xd42a72));
  for (const s of [-1, 1]) m.fill([s * 4.95 - 0.45, y, z - 0.8], [0.9, 16, 1.1], [0.9, 1, 1.1], (_, r) => (r % 2 ? MAGENTA : 0xd42a72));
  for (let i = 0; i < 4; i++) {
    m.one(-3.6 + i * 2.4, y + 17.3, z + 0.7, 0.3, 0.9, 1.5, PAPER);
    m.one(-3.6 + i * 2.4, y + 17.5, z + 1.7, 0.9, 0.5, 0.7, YELLOW, 'on');
  }
  // On the roof: the sign, and masts with a red light.
  m.fill([-6.4, 21.2, -6.4], [12.8, 0.8, 6.8], [1.6, 0.8, 3.4], LILAC);
  m.fill([-2.6, 22, -3.4], [5.2, 4.6, 1], [1.3, 1.15, 1], NIGHT);
  m.sign(sign, 0, 24.3, -2.2, 0.72, CYAN);
  for (const s of [-1, 1]) {
    m.fill([s * 4.6 - 0.2, 22, -4], [0.4, 3.6, 0.4], [0.4, 0.9, 0.4], PAPER);
    m.one(s * 4.6, 26, -3.8, 0.7, 0.7, 0.7, RED, 'blink');
  }
  return m.done(y, z);
}

/** A castle gate: two towers with flags, and the screen in the gateway. */
export function castle(sign: Sign): Build {
  const m = new Mason(), rnd = dice(21), y = 1.6, z = 0.3;
  const STONE = [0x8d87c4, 0x7d76b6, 0x9a94d0, 0x6f68a6], stone: Paint = () => STONE[Math.floor(rnd() * STONE.length)];
  m.fill([-8.5, 0, -6], [17, 0.8, 9], [1.7, 0.8, 2.25], () => (rnd() < 0.5 ? 0x4f9a2e : 0x61b63a));
  // Steps up to the gate.
  m.fill([-4, 0.8, 0.8], [8, 0.4, 1.8], [1.6, 0.4, 1.8], PAPER);
  m.fill([-4.5, 0.8, -0.6], [9, 0.8, 1.4], [1.5, 0.8, 1.4], 0xc7c3ec);
  for (const s of [-1, 1]) {
    m.fill([s * 6.1 - 1.6, 0.8, -3], [3.2, 19.4, 4.4], [1.6, 0.97, 2.2], (c, r) => (r === 9 && c === 0 ? { color: YELLOW, glow: 'on' } : (stone as () => number)()), true);
    // Battlements, then the flag.
    m.fill([s * 6.1 - 2, 20.2, -3.4], [4, 0.9, 5.2], [1, 0.9, 1.3], LILAC);
    m.fill([s * 6.1 - 2, 21.1, -3.4], [4, 1.1, 5.2], [0.8, 1.1, 1.04], (c) => (c % 2 ? null : LILAC));
    m.fill([s * 6.1 - 0.15, 21.1, -1], [0.3, 5, 0.3], [0.3, 1, 0.3], PAPER);
    m.fill([s * 6.1 + (s < 0 ? -2.55 : 0.15), 24.1, -1], [2.4, 1.8, 0.3], [0.8, 0.6, 0.3], (c, r) => ((c + r) % 2 ? (s < 0 ? MAGENTA : CYAN) : s < 0 ? 0xd42a72 : 0x1689a0));
  }
  // The wall over the gate.
  m.fill([-4.6, 17.7, -2.4], [9.2, 3.2, 3], [1.15, 0.8, 1.5], stone, true);
  m.fill([-4.6, 20.9, -2.4], [9.2, 1, 3], [0.92, 1, 1.5], (c) => (c % 2 ? LILAC : null));
  m.back(y, z);
  // The shield with the sign on it.
  m.fill([-2, 17.9, 0.7], [4, 4.2, 0.6], [1, 1.05, 0.6], (c, r) => (r === 0 && (c === 0 || c === 3) ? null : RED));
  m.sign(sign, 0, 20.1, 1.3, 0.62, YELLOW);
  // Torches.
  for (const s of [-1, 1]) {
    m.one(s * 6.1, 12.4, 1.8, 0.4, 1.4, 0.4, 0x7a4a1f);
    m.one(s * 6.1, 13.5, 1.8, 0.9, 0.9, 0.9, YELLOW, 'blink');
    m.one(s * 6.1, 14.2, 1.8, 0.5, 0.7, 0.5, RED, 'blink');
  }
  return m.done(y, z);
}

export const BUILDS = [cabinet, tower, castle];

/** How each block travels: where it comes from, when, and which way it flies apart. All 0 to 1, or -1 to 1. */
export function flight(blocks: Block[], height: number): { delay: number; from: [number, number, number]; spin: [number, number, number]; out: [number, number, number] }[] {
  const rnd = dice(99), spread = () => rnd() * 2 - 1;
  return blocks.map(({ at: [x, y, z] }) => {
    const around = Math.atan2(z + 3, x || 0.01) + spread() * 0.9, far = 16 + rnd() * 16;
    return {
      // From the ground up, not quite in order. The last ones still get to settle before it's done.
      delay: Math.max(0, (y / height) * 0.74 + rnd() * 0.12),
      from: [x + Math.cos(around) * far, y + 8 + rnd() * 14, z + Math.sin(around) * far * 0.6 + 6],
      spin: [spread() * 5, spread() * 5, spread() * 3],
      out: [x * 0.6 + spread() * 6, spread() * 4 + (y - height * 0.4) * 0.35, 5 + rnd() * 9],
    };
  });
}
