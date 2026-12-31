// The iPhone app's build, without an iPhone. Chrome plays the app's window: it gets Capacitor's own
// bridge script, and a stand-in for iOS answers on the other end and writes down what it's asked.
// How the app looks and feels on a phone still has to be checked on one.
//
//   - the finished build plays without the internet: the AI comes from inside the app
//   - opened without a connection, it says so and signs in once there is one
//   - links, the QR code and the Clips button go to the website, never to the app's own address
//   - a clip is shared through iOS as a real MP4, and there's no Post button (no Google sign-in here)
//   - the screen is kept on during a match, and let go of after it
//   - the Xcode project has what Apple asks for
//
// Run with `npm run test:app`.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { mkdtempSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { BRAND } from '../../src/ui/brand.ts';
import { firstKillWins } from '../e2e/clips.mjs';
import { makeVideo } from '../e2e/make-video.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = `https://${BRAND.address}`;
const DEV = 4641, BUILT = 4642;
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
let failures = 0;
const check = (cond, msg) => {
  if (!cond) failures++;
  console.log(`  ${cond ? 'ok ' : 'FAIL'} ${msg}`);
};

const bridge = readFileSync(join(root, 'node_modules/@capacitor/ios/Sources/Capacitor/assets/native-bridge.js'), 'utf8');
const plugins = { Filesystem: ['writeFile'], Share: ['share'], KeepAwake: ['keepAwake', 'allowSleep'] };
/** What iOS puts in the page before the game loads, and its answers. */
const asPhone = `
  window.Capacitor = { DEBUG: false, isLoggingEnabled: false, Plugins: {} };
  window.CapacitorNativeConfig = { cookiesEnabled: false, httpEnabled: false };
  window.__asked = [];
  window.webkit = { messageHandlers: { bridge: { postMessage: (m) => {
    if (m.type === 'js.error') return;
    window.__asked.push({ what: m.pluginId + '.' + m.methodName, options: m.options });
    const data = m.methodName === 'writeFile' ? { uri: 'file:///cache/' + m.options.path } : {};
    setTimeout(() => window.Capacitor.fromNative({ callbackId: m.callbackId, pluginId: m.pluginId, methodName: m.methodName, success: true, save: false, data }));
  } } } };
  ${bridge}
  window.Capacitor.PluginHeaders = ${JSON.stringify(Object.entries(plugins).map(([name, methods]) => ({ name, methods: methods.map((m) => ({ name: m, rtype: 'promise' })) })))};
`;
const asked = (page, what) => page.waitForFunction((what) => window.__asked.findLast((a) => a.what === what), what, { timeout: 8000 }).then((h) => h.jsonValue(), () => null);

async function phone(video) {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, '--autoplay-policy=no-user-gesture-required', '--disable-accelerated-video-encode'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['camera'] });
  await context.addInitScript(asPhone);
  // Neither the real site nor anything else outside this computer.
  const outside = [];
  await context.route((url) => !['127.0.0.1', 'localhost'].includes(url.hostname) && /^(https?|wss?):/.test(url.protocol), (route) => {
    outside.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => check(false, `The page threw: ${e.message}`));
  return { browser, page, outside };
}

/** The finished build: what goes in the App Store file. */
async function built(video) {
  const dir = join(root, 'dist-app');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
  const server = createServer((req, res) => {
    const file = join(dir, normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    const at = existsSync(file) && extname(file) ? file : join(dir, 'index.html');
    // Like the app: a file it doesn't know the kind of is just bytes.
    res.setHeader('content-type', types[extname(at)] ?? 'application/octet-stream').end(readFileSync(at));
  }).listen(BUILT, '127.0.0.1');
  const { browser, page, outside } = await phone(video);
  try {
    const own = [];
    page.on('request', (r) => own.push(new URL(r.url()).pathname));
    // Opened without a connection, which then comes back.
    const signIn = (url) => url.port === '9099';
    await page.route(signIn, (route) => route.abort());
    await page.goto(`http://127.0.0.1:${BUILT}/`);
    await page.getByRole('link', { name: 'Practice' }).waitFor();
    const noConnection = page.getByText('No internet connection. Trying again.');
    const told = await noConnection.waitFor({ timeout: 15000 }).then(() => true, () => false);
    await page.unroute(signIn);
    const back = await noConnection.waitFor({ state: 'detached', timeout: 15000 }).then(() => true, () => false);
    check(told && back, `Opened offline, it says so and carries on once there's a connection (${told ? 'said so' : 'said nothing'}, ${back ? 'carried on' : 'stuck'})`);
    await page.goto(`http://127.0.0.1:${BUILT}/#/range`);
    // Practice and matches use the same AI; this screen has its numbers.
    const ai = await page.waitForFunction(() => { const t = document.querySelector('[data-testid="range-stats"]')?.innerText ?? ''; return /AI (GPU|CPU)/.test(t) && /[1-9]\d* checks/.test(t); }, null, { timeout: 40000 }).then(() => true, () => false);
    check(ai && own.some((p) => p.endsWith('/efficientdet_lite0.tflite')) && own.some((p) => p.endsWith('.wasm')), `The AI runs from inside the app (${(await page.getByTestId('range-stats').innerText().catch(() => 'nothing on screen')).split('\n').slice(0, 2).join(', ')})`);
    check(outside.length === 0, `It asks for nothing on the internet${outside.length ? `, but: ${outside.join(', ')}` : ''}`);
    const files = readdirSync(dir, { recursive: true }).map(String);
    check(!files.some((f) => f.endsWith('.map')) && files.some((f) => f.endsWith('selfie_multiclass_256x256.tflite')), 'It has both AI models, and no source maps');
  } finally {
    await browser.close();
    server.close();
  }
}

/** A match in the app, with the magenta stand-in for a person (dev builds only). */
async function played(personVideo, emptyVideo) {
  const vite = spawn('npx', ['vite', '--port', String(DEV), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: root, env: { ...process.env, LT_HTTP: '1', LT_APP: '1', LT_PORT: String(DEV) }, stdio: 'ignore' });
  const base = `http://127.0.0.1:${DEV}`;
  for (let i = 0; i < 100 && !(await fetch(base).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 200));
  await fetch('http://127.0.0.1:9000/clips/open.json?ns=demo-laser-tag-default-rtdb', { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: 'true' });
  const [ann, bob] = await Promise.all([phone(personVideo), phone(emptyVideo)]);
  const A = ann.page, B = bob.page;
  try {
    await A.goto(`${base}/?testdetector=1#/`);
    const clipsButton = A.getByRole('link', { name: 'Clips' });
    await clipsButton.waitFor({ timeout: 10000 });
    check((await clipsButton.getAttribute('href')) === `${SITE}/#/clips`, 'The Clips button opens the website');
    await A.getByLabel('Your name').fill('Ann');
    await A.getByRole('button', { name: 'Create game' }).click();
    await A.waitForURL(/#\/g\/[A-Z]{4}$/, { timeout: 15000 });
    const code = A.url().split('/').pop();
    await A.getByRole('button', { name: 'Share' }).click();
    const link = await asked(A, 'Share.share');
    check(link?.options.url === `${SITE}/#/g/${code}`, `Share in the lobby gives iOS the website's link (${link?.options.url})`);

    await B.goto(`${base}/?testdetector=1#/g/${code}`);
    await B.getByLabel('Your name').fill('Bob');
    await B.getByRole('button', { name: /join/i }).click();
    await A.getByText('Bob').waitFor({ timeout: 10000 });
    await firstKillWins(code);
    await A.waitForFunction(() => !document.querySelector('button.btn-primary:disabled'), null, { timeout: 10000 });
    await A.getByRole('button', { name: 'Start game' }).click();
    await A.getByText('Get in position').waitFor({ timeout: 10000 });
    await A.getByText('Get in position').waitFor({ state: 'detached', timeout: 15000 });
    check(!!(await asked(A, 'KeepAwake.keepAwake')), 'The screen is kept on during the match');
    for (let i = 0; i < 4; i++) {
      await A.getByTestId('fire').dispatchEvent('pointerdown');
      await A.waitForTimeout(550);
    }
    check(await A.getByTestId('round-won').locator('[data-on]').waitFor({ timeout: 6000 }).then(() => true, () => false), 'The replay plays right after the kill');
    await A.getByRole('button', { name: 'Scoreboard' }).click();
    await A.getByTestId('scoreboard').waitFor({ timeout: 8000 });
    check(!!(await asked(A, 'KeepAwake.allowSleep')), 'It may turn off again after it');
    await A.getByTestId('clip-video').first().waitFor({ timeout: 45000 });
    const card = A.locator('.clip-card');
    check((await card.getByRole('button', { name: 'Post' }).count()) === 0 && (await card.getByRole('button', { name: 'Sticker' }).count()) === 1, 'The clip has a sticker, and no Post button');
    await card.getByRole('button', { name: 'Share' }).click();
    const file = await asked(A, 'Filesystem.writeFile');
    const bytes = Buffer.from(file?.options.data ?? '', 'base64');
    check(bytes.subarray(4, 8).toString() === 'ftyp' && bytes.length > 100_000 && file.options.directory === 'CACHE', `The clip is written as a real MP4 (${file?.options.path}, ${Math.round(bytes.length / 1024)} KB)`);
    await A.waitForFunction(() => window.__asked.findLast((a) => a.what === 'Share.share')?.options.files, null, { timeout: 8000 }).catch(() => {});
    const shared = await asked(A, 'Share.share');
    check(shared?.options.files?.[0] === `file:///cache/${file?.options.path}`, 'Then iOS is asked to share that file');
    const calls = [...ann.outside, ...bob.outside];
    check(calls.length === 0, `The match asks for nothing on the internet${calls.length ? `, but: ${calls.join(', ')}` : ''}`);
  } catch (e) {
    check(false, e.message);
  } finally {
    await ann.browser.close();
    await bob.browser.close();
    vite.kill();
  }
}

function project() {
  const app = join(root, 'ios/App/App');
  const plist = readFileSync(join(app, 'Info.plist'), 'utf8'), pbx = readFileSync(join(root, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8');
  check(/NSCameraUsageDescription/.test(plist) && /NSPhotoLibraryAddUsageDescription/.test(plist), 'iOS can say what the camera and saving to Photos are for');
  check(!/—|–/.test(plist), 'No long dashes in what iOS shows');
  const icon = readFileSync(join(app, 'Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'));
  check(icon.readUInt32BE(16) === 1024 && icon.readUInt32BE(20) === 1024 && icon[25] === 2, 'The icon is 1024x1024 without transparency');
  check(/PrivacyInfo\.xcprivacy in Resources/.test(pbx) && existsSync(join(app, 'PrivacyInfo.xcprivacy')), "Apple's privacy file is in the app");
  check((pbx.match(/PRODUCT_BUNDLE_IDENTIFIER = com\.hedmon1\.lasertag;/g) ?? []).length === 2 && !/TARGETED_DEVICE_FAMILY = "1,2"/.test(pbx), "It has the game's own id, and is for iPhones only");
  const kept = readFileSync(join(root, 'ios/App/CapApp-SPM/Package.swift'), 'utf8');
  check(['CapacitorShare', 'CapacitorFilesystem', 'CapacitorCommunityKeepAwake'].every((p) => kept.includes(p)), 'The project includes all three plugins');
  check(!/\/Users\//.test(pbx + plist + kept), "Nothing in it points at one person's computer");
}

const work = mkdtempSync(join(tmpdir(), 'laser-tag-app-'));
const personVideo = makeVideo('person', join(work, 'person.y4m')), emptyVideo = makeVideo('empty', join(work, 'empty.y4m'));
project();
const limit = setTimeout(() => {
  console.log('\nFAIL Still busy after 2 minutes');
  process.exit(1);
}, 120_000);
await Promise.all([built(emptyVideo), played(personVideo, emptyVideo)]);
clearTimeout(limit);
console.log(failures ? `\n${failures} check(s) failed` : '\nAll app checks passed');
process.exit(failures ? 1 : 0);
