// Draws the iPhone app's icon and launch picture: the pixel crosshair from the page's icon
// (index.html), on the same 16x16 grid. Run it after changing the shapes: npm run icon
import { crc32, deflateSync } from 'node:zlib';
import { rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const assets = join(dirname(fileURLToPath(import.meta.url)), '../ios/App/App/Assets.xcassets');
const INK = [0x0b, 0x0a, 0x1f], LIME = [0xc6, 0xff, 0x3a], PINK = [0xff, 0x3d, 0x8b];
const BARS = [[7, 1, 2, 5], [7, 10, 2, 5], [1, 7, 5, 2], [10, 7, 5, 2]];
const inside = (x, y, [bx, by, w, h]) => x >= bx && x < bx + w && y >= by && y < by + h;
const color = (x, y) => (inside(x, y, [7, 7, 2, 2]) ? PINK : BARS.some((b) => inside(x, y, b)) ? LIME : INK);

/** A square PNG without transparency, which Apple doesn't allow in an icon. */
function png(size, at) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) raw.set(at(x, y), y * (size * 3 + 1) + 1 + x * 3);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// The icon has a little more room around it: iOS rounds its corners.
const ROOM = 128, CELL = (1024 - ROOM * 2) / 16;
writeFileSync(join(assets, 'AppIcon.appiconset/AppIcon-512@2x.png'), png(1024, (x, y) => color(Math.floor((x - ROOM) / CELL), Math.floor((y - ROOM) / CELL))));

const splash = join(assets, 'Splash.imageset');
for (const old of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) rmSync(join(splash, old), { force: true });
const images = [1, 2, 3].map((scale) => {
  const filename = `crosshair@${scale}x.png`;
  writeFileSync(join(splash, filename), png(128 * scale, (x, y) => color(Math.floor(x / (8 * scale)), Math.floor(y / (8 * scale)))));
  return { idiom: 'universal', filename, scale: `${scale}x` };
});
writeFileSync(join(splash, 'Contents.json'), `${JSON.stringify({ images, info: { version: 1, author: 'xcode' } }, null, 2)}\n`);
console.log('Drew the icon and the launch picture');
