import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { readFileSync } from 'node:fs';
import { BRAND, GAME_NAME } from './src/ui/brand.ts';

const mediapipeVersion = JSON.parse(readFileSync(new URL('./node_modules/@mediapipe/tasks-vision/package.json', import.meta.url), 'utf8')).version;

// HTTPS is on by default so phones on the same Wi-Fi can open the camera (browsers only
// allow the camera on https or localhost). The E2E run sets LT_HTTP=1 and uses localhost.
const https = process.env.LT_HTTP !== '1';

// The iPhone app's build (scripts/build-app.mjs): see src/native.ts. Its AI files are inside it.
const app = process.env.LT_APP === '1';
if (app) {
  process.env.VITE_MEDIAPIPE_WASM_URL = '/mediapipe/wasm';
  process.env.VITE_PERSON_MODEL_URL = '/mediapipe/models/efficientdet_lite0.tflite';
  process.env.VITE_CUTTER_MODEL_URL = '/mediapipe/models/selfie_multiclass_256x256.tflite';
}

// In emulator mode over HTTPS, the page talks to the Auth and Database emulators through
// this dev server, so a phone never needs a plain-http connection (which Safari blocks).
const emulatorProxy = {
  '/.ws': { target: 'ws://127.0.0.1:9000', ws: true },
  '/.lp': { target: 'http://127.0.0.1:9000' },
  '/identitytoolkit.googleapis.com': { target: 'http://127.0.0.1:9099' },
  '/securetoken.googleapis.com': { target: 'http://127.0.0.1:9099' },
  '/emulator/': { target: 'http://127.0.0.1:9099' },
  // The clips server, and its files.
  '/demo-laser-tag/': { target: 'http://127.0.0.1:5001' },
  '/v0/': { target: 'http://127.0.0.1:9199' },
};

/** Puts the game's name and address in index.html, for the title and link previews. */
const brandInPage = {
  name: 'brand-in-page',
  transformIndexHtml: (html: string) => html.replaceAll('{{name}}', GAME_NAME).replaceAll('{{about}}', BRAND.about).replaceAll('{{address}}', BRAND.address),
};

export default defineConfig({
  plugins: [react(), brandInPage, ...(https ? [basicSsl()] : [])],
  define: { __MEDIAPIPE_VERSION__: JSON.stringify(mediapipeVersion), __APP__: JSON.stringify(app) },
  server: {
    host: true,
    port: Number(process.env.LT_PORT ?? 4630),
    strictPort: true,
    proxy: emulatorProxy,
  },
  preview: { host: true, port: 4631, proxy: emulatorProxy },
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: !app },
  ...(app ? { cacheDir: 'node_modules/.vite-app' } : {}),
});
