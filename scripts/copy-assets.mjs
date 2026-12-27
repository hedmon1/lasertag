// Copies MediaPipe's WebAssembly runtime into public/ so the body AI loads from this site
// instead of a CDN. Runs before dev, build and the E2E test. With --models it also downloads the
// two AI models (24 MB), which the iPhone app has inside it.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const to = join(root, 'public/mediapipe/wasm');
if (!existsSync(from)) throw new Error('Run npm install first: @mediapipe/tasks-vision is missing.');
mkdirSync(to, { recursive: true });
cpSync(from, to, { recursive: true });
console.log('MediaPipe runtime copied to public/mediapipe/wasm');

// The same files the website downloads (src/detect/people.ts and cutter.ts), and what they have to be.
const MODELS = [
  ['object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite', '4b59100025bea1235a84c1038879a6cccc9f6c49f5e41144e91e74d99e780993'],
  ['image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite', 'c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0'],
];
if (process.argv.includes('--models')) {
  const dir = join(root, 'public/mediapipe/models');
  mkdirSync(dir, { recursive: true });
  const right = (bytes, sum) => createHash('sha256').update(bytes).digest('hex') === sum;
  await Promise.all(MODELS.map(async ([path, sum]) => {
    const name = path.split('/').at(-1), file = join(dir, name);
    if (existsSync(file) && right(readFileSync(file), sum)) return;
    const r = await fetch(`https://storage.googleapis.com/mediapipe-models/${path}`);
    if (!r.ok) throw new Error(`${name}: Google said ${r.status}`);
    const bytes = Buffer.from(await r.arrayBuffer());
    if (!right(bytes, sum)) throw new Error(`${name} isn't the file this was made with. If Google changed it on purpose, test it and update its checksum here.`);
    writeFileSync(file, bytes);
  }));
  console.log('AI models are in public/mediapipe/models');
}
