// What a release does to people who have the page open. Builds the site twice (as two releases),
// serves it with the hosting settings from firebase.json, and swaps the second one in while a
// page from the first is open. The builds have no project settings, so they can't reach the real game.
//
//   - the page itself is never kept by the browser, so the next visit gets the new release
//   - a file from the old release is a plain "not found", and any other address opens the game
//   - someone who still has the old page open gets the new one when they tap a button that needs
//     a file that's gone, and lands on the screen they asked for
//   - without a connection they get a Try again button instead of a blank page
//   - the AI loads and runs in the release build (needs the internet: about 21 MB)
//
// Run with `npm run test:release`.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const work = mkdtempSync(join(tmpdir(), 'laser-tag-release-'));
const site = join(work, 'site');
const PORT = 4638;
const BASE = `http://127.0.0.1:${PORT}`;
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

let failures = 0;
const check = (cond, msg) => {
  if (!cond) failures++;
  console.log(`  ${cond ? 'ok ' : 'FAIL'} ${msg}`);
};

function build(name, assets) {
  const to = join(work, name);
  const r = spawnSync('npx', ['vite', 'build', '--mode', 'offline', '--outDir', to, '--assetsDir', assets, '--logLevel', 'error'], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`The build failed:\n${r.stdout}${r.stderr}`);
  const real = readdirSync(join(to, assets)).some((f) => f.endsWith('.js') && /AIza[\w-]{30}/.test(readFileSync(join(to, assets, f), 'utf8')));
  if (real) throw new Error('This build has the real project in it. Not opening it.');
  return to;
}
const release = (from) => {
  rmSync(site, { recursive: true, force: true });
  cpSync(from, site, { recursive: true });
};

const first = build('first', 'assets'), second = build('second', 'assets/second');
release(first);
const { hosting } = JSON.parse(readFileSync(join(root, 'firebase.json'), 'utf8'));
writeFileSync(join(work, 'firebase.json'), JSON.stringify({ hosting: { ...hosting, public: 'site' }, emulators: { hosting: { host: '127.0.0.1', port: PORT }, ui: { enabled: false }, hub: { port: 4639 }, logging: { port: 4640 } } }));
const server = spawn('firebase', ['emulators:start', '--only', 'hosting', '--project', 'demo-laser-tag'], { cwd: work, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
server.stdout.on('data', (d) => (log += d));
server.stderr.on('data', (d) => (log += d));

let browser;
try {
  for (let i = 0; ; i++) {
    if (await fetch(BASE).then((r) => r.ok, () => false)) break;
    if (i > 150) throw new Error(`The hosting emulator didn't start:\n${log}`);
    await new Promise((r) => setTimeout(r, 200));
  }

  const get = async (path) => { const r = await fetch(BASE + path); return { status: r.status, cache: r.headers.get('cache-control'), html: (await r.text()).includes('id="root"') }; };
  const home = await get('/'), gone = await get('/assets/Practice-old.js'), other = await get('/some/page');
  check(home.html && home.cache === 'no-cache', `The page is checked for a newer one on every visit (Cache-Control: ${home.cache})`);
  check(gone.status === 404 && !gone.html, `A file from an old release is not found (${gone.status})`);
  check(other.status === 200 && other.html, 'Any other address opens the game');

  browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 664 }, permissions: ['camera'] });
  const page = await context.newPage();
  let loads = 0;
  page.on('load', () => loads++);
  const from = () => page.evaluate(() => (document.querySelector('script[src*="assets/second"]') ? 'second' : 'first'));
  const practice = (p) => p.getByRole('link', { name: 'Practice' }).or(p.getByRole('button', { name: 'Practice' })).first();
  const camera = (p) => p.locator('.hud').waitFor({ timeout: 15000 }).then(() => true, () => false);

  await page.goto(BASE);
  await practice(page).waitFor();
  const old = await from();
  release(second);
  await practice(page).click();
  check((await camera(page)) && old === 'first' && (await from()) === 'second' && loads === 2, `Tapping Practice on a page from before a release gets the new one, and opens Practice (${loads - 1} reload)`);
  await page.goto(`${BASE}/#/range`);
  const stats = page.getByTestId('range-stats');
  const ai = await page.waitForFunction(() => { const t = document.querySelector('[data-testid="range-stats"]')?.innerText ?? ''; return /AI (GPU|CPU)/.test(t) && /[1-9]\d* checks/.test(t); }, null, { timeout: 60000 }).then(() => true, () => false);
  check(ai, `The AI loads and runs in the release build (${(await stats.innerText().catch(() => 'nothing on screen')).split('\n').slice(0, 2).join(', ')})`);

  const lost = await context.newPage();
  await lost.goto(BASE);
  await practice(lost).waitFor();
  await lost.route('**/assets/**', (r) => r.abort());
  await lost.evaluate(() => sessionStorage.setItem('lt.reloadedAt', String(Date.now())));
  await practice(lost).click();
  const again = lost.getByRole('button', { name: 'Try again' });
  check(await again.waitFor({ timeout: 8000 }).then(() => true, () => false), 'Without a connection there is a Try again button');
  await lost.unroute('**/assets/**');
  await again.click();
  check(await camera(lost), 'and it works once the connection is back');
} catch (e) {
  check(false, e.message);
} finally {
  await browser?.close();
  server.kill('SIGINT');
  await Promise.race([new Promise((r) => server.on('exit', r)), new Promise((r) => setTimeout(r, 5000))]);
  rmSync(work, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll release checks passed');
process.exit(failures ? 1 : 0);
