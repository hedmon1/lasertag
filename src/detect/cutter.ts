// The AI that cuts a person out of a photo, for stickers: Google MediaPipe's selfie multiclass
// segmenter, running on the phone. It's 16 MB, so it only downloads when someone opens their first
// sticker. The 0.25 MB one was tried first: it lost arms held out and took furniture along.
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import { usingTestDetector, wasmBase } from './people.ts';

const MODEL_URL =
  import.meta.env.VITE_CUTTER_MODEL_URL ??
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite';
const MODEL_BYTES = 16_371_837;

/** For every spot of the picture, row by row, how surely it's a person (0 to 1). */
export type Cutter = (picture: HTMLCanvasElement) => Float32Array;

/**
 * The stand-in for the end-to-end test (people.ts): it takes the magenta rectangle and cuts the
 * shape of a person out of it, or nothing sensible after `window.__ltBadCut = true`.
 */
const testCutter: Cutter = (picture) => {
  const { width: w, height: h } = picture;
  const px = picture.getContext('2d')!.getImageData(0, 0, w, h).data;
  const on = (i: number) => px[i * 4] > 200 && px[i * 4 + 1] < 90 && px[i * 4 + 2] > 200;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let i = 0; i < w * h; i++) {
    if (!on(i)) continue;
    const x = i % w, y = (i - x) / w;
    x0 = Math.min(x0, x), x1 = Math.max(x1, x), y0 = Math.min(y0, y), y1 = Math.max(y1, y);
  }
  const bad = (window as unknown as { __ltBadCut?: boolean }).__ltBadCut;
  return Float32Array.from({ length: w * h }, (_, i) => {
    const x = ((i % w) - x0) / (x1 - x0), y = (Math.floor(i / w) - y0) / (y1 - y0);
    if (bad || x < 0 || x > 1 || y < 0 || y > 1) return 0;
    const head = ((x - 0.5) / 0.3) ** 2 + ((y - 0.12) / 0.12) ** 2 < 1;
    return head || (y > 0.2 && Math.abs(x - 0.5) < 0.42) ? 1 : 0;
  });
};

/** Downloads the model, saying how far along it is. */
async function download(onProgress: (done: number) => void): Promise<Uint8Array> {
  const r = await fetch(MODEL_URL);
  if (!r.ok || !r.body) throw new Error(`The cut-out AI did not download (${r.status})`);
  const size = Number(r.headers.get('content-length')) || MODEL_BYTES;
  const parts: Uint8Array[] = [], reader = r.body.getReader();
  let got = 0, told = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    const done100 = Math.min(100, Math.floor((got / size) * 100));
    if (done100 > told) onProgress((told = done100) / 100);
  }
  const all = new Uint8Array(got);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

let loading: Promise<ImageSegmenter> | null = null;

export async function loadCutter(onProgress: (done: number) => void): Promise<Cutter> {
  if (usingTestDetector) return testCutter;
  loading ??= (async () => {
    const [fileset, model] = await Promise.all([FilesetResolver.forVisionTasks(wasmBase()), download(onProgress)]);
    // One photo at a time: the processor is quick enough, and works the same on every phone.
    return ImageSegmenter.createFromOptions(fileset, { baseOptions: { modelAssetBuffer: model, delegate: 'CPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false });
  })();
  loading.catch(() => (loading = null)); // the next try starts over
  const ai = await loading;
  return (picture) => {
    const { confidenceMasks: masks = [] } = ai.segment(picture);
    // The first one is the background. The rest are hair, skin, face, clothes and what they carry.
    const person = masks[0].getAsFloat32Array().map((v) => 1 - v);
    for (const m of masks) m.close();
    return person;
  };
}

/** Frees its memory. A match needs it more, and the browser still has the download. */
export function closeCutter() {
  loading?.then((ai) => ai.close(), () => {});
  loading = null;
}
