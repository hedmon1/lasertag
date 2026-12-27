// Builds the game for the iPhone app into dist-app/ and puts it in the Xcode project (ios/).
//   npm run build:app              the real one. Without a .env.production.local it takes the
//                                  project's settings from the website, where they're public
//   npm run build:app -- --offline for the tests: no project in it, so it only knows the emulators
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND } from '../src/ui/brand.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-app');
const offline = process.argv.includes('--offline');
const env = { ...process.env, LT_APP: '1' };
const run = (command, ...args) => {
  const r = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

if (!offline && !existsSync(join(root, '.env.production.local'))) {
  const r = await fetch(`https://${BRAND.address}/__/firebase/init.json`);
  if (!r.ok) throw new Error(`The website didn't give the project's settings (${r.status})`);
  const c = await r.json();
  Object.assign(env, { VITE_FIREBASE_API_KEY: c.apiKey, VITE_FIREBASE_AUTH_DOMAIN: c.authDomain, VITE_FIREBASE_DATABASE_URL: c.databaseURL, VITE_FIREBASE_PROJECT_ID: c.projectId, VITE_FIREBASE_APP_ID: c.appId });
}

run('node', 'scripts/copy-assets.mjs', '--models');
run('npx', 'vite', 'build', ...(offline ? ['--mode', 'offline'] : []), '--outDir', 'dist-app', '--emptyOutDir');

// Every iPhone the app runs on can use the fast runtime, so the others stay out (27 MB).
const wasm = join(out, 'mediapipe/wasm');
for (const f of readdirSync(wasm)) if (!/^vision_wasm_internal\./.test(f)) rmSync(join(wasm, f));
rmSync(join(out, 'preview.png'), { force: true });

const real = readdirSync(join(out, 'assets')).some((f) => f.endsWith('.js') && /AIza[\w-]{30}/.test(readFileSync(join(out, 'assets', f), 'utf8')));
if (real === offline) throw new Error(offline ? 'This build has the real project in it' : "This build has no project in it, so the app couldn't connect");

if (!offline) run('npx', 'cap', 'sync', 'ios');
