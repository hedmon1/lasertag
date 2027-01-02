// End-to-end two-player game on the emulators with real Chrome browsers and fake cameras.
//
//   Ann hosts. Her camera films a person (a magenta stand-in; see make-video.mjs).
//   Bob joins, and picks the shotgun in the Armory. His camera films an empty room. A third
//   player is turned away.
//   Bob fires and misses. Bob throws a flashbang at an empty room; Ann throws one and Bob's
//   screen goes white until it wears off. Ann fires her pistol four times: Bob sees each hit, then the
//   elimination screen with a kill cam, then respawns. Ann ends the game and both see the
//   scoreboard. In a second round Ann takes the SMG and holds Fire until Bob is out. Bob
//   respawns and throws a grenade at an empty room (Ann gets the warning, nothing else); Ann
//   throws one at Bob, who gets the warning, then takes 60. The scoreboard shows it.
//   A second match with fresh players: Ann's camera films Bob further back with the crosshair on
//   his head, and two pistol headshots take him out. They finish it with both phones sideways.
//
//   In another, Ann wins on her first kill: the match lingers a second, the replay of it is made
//   on her scoreboard, and the saved video is checked with ffprobe (clips.mjs).
//
//   In another they play the match a new game starts as: 3 seconds after each kill Bob is back, and
//   at the end Ann has the replay of every one (match.mjs).
//
//   In another they play in rounds, with the replay and the break after every kill (rounds.mjs), and
//   in another a Quick Draw duel (duel.mjs).
//
//   In another, both film each other, turn their phones mid-match, and one reloads (turn.mjs).
//
//   When those are done, and with the clips page open: Ann posts her clip, and Bob finds out, watches
//   it, comments and removes it (feed.mjs). Then the buildings under the home page, with the day's top
//   clips on them, and voting there (home.mjs). Those two run alone, because the open page changes the menus.
//
//   In a third game, every menu and the match screen are checked at six screen sizes, and in a
//   fourth, Practice and the Range test, with both Fire buttons and how the gun moves (screens.mjs).
//
// The games share nothing, so three run at a time (AT_ONCE); each prints its own report. To run only
// some of them: E2E=screens npm run test:e2e (or main, headshots, clips, match, rounds, duel, turn, practice, feed, home; commas for several).
//
// Run with `npm run test:e2e` (starts the emulators around this script).
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { makeVideo } from './make-video.mjs';
import { clipMatch, saveSticker } from './clips.mjs';
import { duelMatch } from './duel.mjs';
import { normalMatch } from './match.mjs';
import { turnMatch } from './turn.mjs';
import { roundsMatch } from './rounds.mjs';
import { feedMatch } from './feed.mjs';
import { homeMatch } from './home.mjs';
import { gunInView, misfits, practiceMatch, screensMatch, scoreboardParts } from './screens.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const out = join(here, 'out');
mkdirSync(out, { recursive: true });
const PORT = 4632;
const BASE = `http://127.0.0.1:${PORT}`;
// Dev builds only: treat the magenta stand-in as a person.
const APP = `${BASE}/?testdetector=1`;
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/** Matches played at the same time. Each is two browsers, and more than this makes them all late. */
const AT_ONCE = Number(process.env.AT_ONCE ?? 3);

let failures = 0;
/** The lines of the match being played; printed together when it ends. */
const report = new AsyncLocalStorage();
const say = (line) => (report.getStore() ? report.getStore().push(line) : console.log(line));
const step = (msg) => say(`  - ${msg}`);
function check(cond, msg) {
  if (cond) say(`  ok  ${msg}`);
  else {
    failures++;
    say(`  FAIL ${msg}`);
  }
}

async function startVite() {
  const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], {
    cwd: root,
    env: { ...process.env, LT_HTTP: '1', LT_PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  vite.stdout.on('data', (d) => (log += d));
  vite.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(BASE)).ok) return vite;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  vite.kill();
  throw new Error(`Vite did not start:\n${log}`);
}

async function player(name, videoFile) {
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${videoFile}`,
      '--autoplay-policy=no-user-gesture-required',
      // In headless Chrome on a Mac the hardware encoder takes about 4 s to start, and the pretend
      // camera never recovers from the wait. The software one starts at once.
      '--disable-accelerated-video-encode',
    ],
  });
  const context = await browser.newContext({ viewport: { width: 420, height: 860 }, permissions: ['camera'] });
  await context.addInitScript(() => localStorage.setItem('lt.quality', '1080p'));
  const page = await context.newPage();
  const mine = report.getStore();
  const lines = (line) => (mine ? mine.push(line) : console.log(line));
  page.on('pageerror', (e) => lines(`  [${name} page error] ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/mediapipe|pose_landmarker|wasm|status of 400/i.test(m.text()) && lines(`  [${name} console] ${m.text()}`));
  return { browser, context, page };
}

/** From the lobby: Change gun, pick `name` in the Armory, equip it and come back. */
async function pickGun(page, name) {
  await page.getByRole('link', { name: 'Change gun' }).click();
  await page.waitForURL(/#\/armory/, { timeout: 8000 });
  await page.getByRole('button', { name: new RegExp(`^${name} `) }).click();
  await page.getByRole('button', { name: 'Equip', exact: true }).click();
  await page.getByRole('button', { name: 'Equipped', exact: true }).waitFor({ timeout: 3000 });
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByText('Lobby').waitFor({ timeout: 8000 });
}

/** The host picks a 5 s respawn: time to look at everything while someone is down. */
async function slowRespawn(page) {
  await page.getByRole('button', { name: 'Change game' }).click();
  await page.getByRole('group', { name: 'Respawn time' }).getByRole('button', { name: '5 s' }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByText('5 s respawn').waitFor({ timeout: 5000 });
}

/** Checks that everything that matters on the scoreboard is on its first screen. */
async function scoreboardFits(page, who, parts) {
  const bad = await misfits(page, `scoreboard-${who}`, parts);
  check(bad.length === 0, bad.length ? `The scoreboard doesn't fit:\n         ${bad.join('\n         ')}` : `The scoreboard fits every screen (${who})`);
}

/**
 * Ann creates a game, Bob joins, the respawn time is 5 s, and the countdown runs out. `setup` gets
 * the game's code before it starts.
 */
async function startMatch(A, B, { names: [ann, bob] = ['Ann', 'Bob'], setup } = {}) {
  await A.goto(`${APP}#/`);
  await A.getByLabel('Your name').fill(ann);
  await A.getByRole('button', { name: 'Create game' }).click();
  await A.waitForURL(/#\/g\/[A-Z]{4}$/, { timeout: 15000 });
  const code = A.url().split('/').pop();
  await slowRespawn(A);
  await B.goto(`${APP}#/`);
  await B.getByLabel('Your name').fill(bob);
  await B.getByLabel('Game code').fill(code);
  await B.getByRole('button', { name: 'Join', exact: true }).click();
  await B.waitForURL(new RegExp(`#/g/${code}$`), { timeout: 15000 });
  await A.getByText(bob).waitFor({ timeout: 10000 });
  await setup?.(code);
  await startMatch.again(A, B);
  return code;
}
/** From the lobby to the end of the countdown. */
startMatch.again = async (A, B) => {
  await A.waitForFunction(() => !document.querySelector('button.btn-primary:disabled'), null, { timeout: 10000 });
  await A.getByRole('button', { name: 'Start game' }).click();
  await A.getByText('Get in position').waitFor({ timeout: 10000 });
  await A.getByText('Get in position').waitFor({ state: 'detached', timeout: 12000 });
  await B.getByText('Get in position').waitFor({ state: 'detached', timeout: 12000 });
};

/** Records how red the screen gets, every frame, from now on (read it with `reds`). */
async function watchRed(page) {
  await page.evaluate(() => {
    window.__red = [];
    if (window.__redWatch) return;
    window.__redWatch = true;
    const step = () => {
      const el = document.querySelector('[data-testid="hurt-red"]');
      if (el) window.__red.push([performance.now(), Number(getComputedStyle(el).opacity)]);
      requestAnimationFrame(step);
    };
    step();
  });
}

/** The reddest it got, how red it is now, and the most flashes (a jump up of 0.25 or more) in any second. */
async function reds(page) {
  const log = await page.evaluate(() => window.__red);
  const jumps = log.filter((x, i) => i && x[1] - log[i - 1][1] >= 0.25).map((x) => x[0]);
  return {
    peak: Math.max(0, ...log.map((x) => x[1])),
    now: log.at(-1)?.[1] ?? 0,
    perSecond: Math.max(0, ...jumps.map((t) => jumps.filter((u) => u >= t && u < t + 1000).length)),
  };
}

/** A scoreboard row's cells: player, K, D, hits, accuracy, heads, nades. */
async function row(page, name) {
  if (!(await page.locator('table.score').count())) await page.getByRole('button', { name: 'Stats' }).click();
  const rows = await page.locator('table.score tbody tr').allInnerTexts();
  return rows.map((r) => r.split('\t').map((c) => c.trim())).find((c) => c[0].endsWith(name)) ?? [];
}

const count = (log, name) => log.filter((x) => x === name).length;

/** Plays one match with its own two browsers, then prints its report. A thrown error fails it. */
async function match(name, annVideo, bobVideo, play) {
  const lines = [];
  await report.run(lines, async () => {
    const ann = await player('Ann', annVideo);
    const bob = await player('Bob', bobVideo);
    try {
      await play(ann.page, bob.page, { ann, bob });
    } catch (e) {
      check(false, e.message);
      await ann.page.screenshot({ path: join(out, `fail-${name}-ann.png`) }).catch(() => {});
      await bob.page.screenshot({ path: join(out, `fail-${name}-bob.png`) }).catch(() => {});
    } finally {
      await ann.browser.close();
      await bob.browser.close();
    }
  });
  console.log(lines.join('\n'));
}

async function main() {
  const personVideo = makeVideo('person', join(here, 'fixtures', 'person.y4m')); // Bob in view
  const emptyVideo = makeVideo('empty', join(here, 'fixtures', 'empty.y4m')); // nobody in view
  const headVideo = makeVideo('head', join(here, 'fixtures', 'head.y4m')); // Bob's head under the crosshair
  const vite = await startVite();
  try {
    const only = process.env.E2E?.split(',');
    const games = [
      ['main', personVideo, emptyVideo, mainMatch],
      ['headshots', headVideo, emptyVideo, headshotMatch],
      ['screens', emptyVideo, emptyVideo, (A, B) => screensMatch(A, B, { app: APP, check, say })],
      ['clips', personVideo, emptyVideo, (A, B) => clipMatch(A, B, { app: APP, check, say, startMatch })],
      ['match', personVideo, emptyVideo, (A, B) => normalMatch(A, B, { app: APP, check, say, out })],
      ['rounds', personVideo, personVideo, (A, B) => roundsMatch(A, B, { app: APP, check, say, out })],
      ['duel', personVideo, emptyVideo, (A, B) => duelMatch(A, B, { app: APP, check, say, out })],
      ['turn', emptyVideo, emptyVideo, (A, B, phones) => turnMatch(A, B, { app: APP, check, say, out, startMatch, pickGun, saveSticker, phones })],
      ['practice', personVideo, emptyVideo, (A, B) => practiceMatch(A, B, { app: APP, check, say })],
    ];
    const left = games.filter(([name]) => !only || only.includes(name));
    const table = async () => {
      for (let next; (next = left.shift()); ) {
        const from = Date.now();
        await match(...next);
        console.log(`  (${next[0]}: ${Math.round((Date.now() - from) / 1000)} s)\n`);
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, table));
    if (!only || only.includes('feed')) await match('feed', personVideo, emptyVideo, (A, B) => feedMatch(A, B, { app: APP, check, say, out, startMatch }));
    if (!only || only.includes('home')) await match('home', emptyVideo, emptyVideo, (A, B, phones) => homeMatch(A, B, { app: APP, check, say, out, phones }));
  } finally {
    vite.kill();
  }
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll E2E checks passed');
  process.exit(failures ? 1 : 0);
}

async function mainMatch(A, B, { bob }) {
  // Ann's phone can't record video, so her scoreboard has the photo of her last kill instead.
  await A.addInitScript(() => delete window.VideoEncoder);
  say('Lobby');
  await A.goto(`${APP}#/`);
  await A.getByLabel('Your name').fill('Ann');
  await A.getByRole('button', { name: 'Create game' }).click();
  await A.waitForURL(/#\/g\/[A-Z]{4}$/, { timeout: 15000 });
  const code = A.url().split('/').pop();
  step(`Ann created game ${code}`);
  check(await A.getByRole('button', { name: 'Start game' }).isDisabled(), 'Start waits for a second player');
  await slowRespawn(A);

  await B.goto(`${APP}#/`);
  await B.getByLabel('Your name').fill('Bob');
  await B.getByLabel('Game code').fill(code);
  await B.getByRole('button', { name: 'Join', exact: true }).click();
  await B.waitForURL(new RegExp(`#/g/${code}$`), { timeout: 15000 });
  await A.getByText('Bob').waitFor({ timeout: 10000 });
  step('Bob joined');

  const C = await bob.context.browser().newContext().then((c) => c.newPage());
  await C.goto(`${APP}#/`);
  await C.getByLabel('Your name').fill('Cat');
  await C.getByLabel('Game code').fill(code);
  await C.getByRole('button', { name: 'Join', exact: true }).click();
  const full = await C.getByText('This game already has 2 players.').waitFor({ timeout: 10000 }).then(() => true, () => false);
  check(full, 'A third player is turned away');
  await C.close();

  await pickGun(B, 'Boomstick');
  await A.locator('.gun-tag').filter({ hasText: 'Boomstick' }).waitFor({ timeout: 8000 });
  check(true, 'Bob picks the shotgun in the Armory, and Ann sees it next to his name');
  check((await B.evaluate(() => localStorage.getItem('lt.gun'))) === 'boomstick', 'Bob\'s phone remembers his gun');
  await A.screenshot({ path: join(out, 'lobby.png') });

  const startBtn = A.getByRole('button', { name: 'Start game' });
  await A.waitForFunction(() => !document.querySelector('button.btn-primary:disabled'), null, { timeout: 10000 });
  await startBtn.click();
  step('Ann started the game');

  say('Countdown and camera');
  await A.getByText('Get in position').waitFor({ timeout: 10000 });
  await A.getByText('Get in position').waitFor({ state: 'detached', timeout: 12000 });
  await B.getByText('Get in position').waitFor({ state: 'detached', timeout: 12000 });
  // Ann's crosshair locks on once the detector sees a person under it.
  await A.locator('.aim-name').filter({ hasText: 'Bob' }).waitFor({ timeout: 10000 });
  check(true, "Ann's crosshair locks on and names Bob");
  check(!(await B.locator('.aim-name').isVisible()), "Bob's crosshair stays unlocked (nobody in his view)");
  // Turning the phone changes the shape of the camera's picture, which the video reports as a resize.
  const turned = await A.evaluate(() => {
    const { video, pipeline } = window.__ltRig;
    const had = pipeline.frames.length;
    video.dispatchEvent(new Event('resize'));
    return [had, pipeline.frames.length];
  });
  const relocked = await A.waitForFunction(() => window.__ltRig.pipeline.frames.some((f) => f.boxes.length), null, { timeout: 5000 }).then(() => true, () => false);
  check(turned[0] > 0 && turned[1] === 0 && relocked, `Turning the phone drops what the AI saw before (${turned[0]} frames), and it finds Bob again`);
  await A.screenshot({ path: join(out, 'ann-aiming.png') });

  say('Shooting');
  await B.getByTestId('fire').dispatchEvent('pointerdown');
  await B.waitForTimeout(900);
  check((await A.locator('.hp').innerText()).includes('100'), "Bob's shot at an empty room misses (Ann still 100 HP)");
  check((await B.locator('.toast, .hitmarker').count()) === 0, 'A miss shows nothing: no popup, no hit marker');
  check((await B.evaluate(() => window.__ltSounds)).includes('gunshot:boomstick'), 'Bob hears his own shotgun');
  check((await B.locator('[data-testid="gun"]').getAttribute('data-gun')) === 'boomstick', 'Bob holds the shotgun on screen');
  await A.waitForFunction(() => window.__ltSounds.includes('distantShot:boomstick'), null, { timeout: 5000 }).then(
    () => check(true, "Ann hears Bob's shotgun from across the field"),
    () => check(false, "Ann hears Bob's shotgun from across the field"),
  );
  say('Flashbang');
  // Bob throws one at an empty room: it bangs somewhere, nobody is caught, and it recharges.
  await B.getByTestId('flash').dispatchEvent('pointerdown');
  await A.waitForFunction(() => window.__ltSounds.includes('flashBang'), null, { timeout: 5000 }).then(
    () => check(true, "Ann hears Bob's flashbang go off somewhere else"),
    () => check(false, "Ann hears Bob's flashbang go off somewhere else"),
  );
  check((await A.getByTestId('flashed').count()) === 0, "Bob's flashbang catches nobody: Ann's screen stays clear");
  const bobFlash = B.getByTestId('flash');
  const charging = (await bobFlash.innerText()).trim();
  check((await bobFlash.isDisabled()) && /^\d+ S$/.test(charging), `Bob's flashbang is recharging ("${charging}")`);
  check((await B.evaluate(() => window.__ltSounds)).includes('flashThrow'), 'Bob hears the pin, the throw and the bang');
  // Ann throws one with Bob in view.
  check((await A.locator('.flash-btn.armed').count()) === 1, "Ann's Flash button lights up with Bob in view");
  await A.getByTestId('flash').dispatchEvent('pointerdown');
  const midThrow = A.screenshot({ path: join(out, 'ann-throwing.png') });
  await B.getByTestId('flashed').waitFor({ timeout: 5000 });
  const whiteText = await B.getByTestId('flashed').innerText();
  const whiteness = Number(await B.getByTestId('flashed').evaluate((e) => getComputedStyle(e).opacity));
  check(/flashed by ann/i.test(whiteText) && whiteness > 0.9, `Bob's screen goes white ("${whiteText}", opacity ${whiteness})`);
  await B.screenshot({ path: join(out, 'bob-flashed.png') });
  await midThrow;
  const bobHeardFlash = await B.evaluate(() => window.__ltSounds.slice());
  check(bobHeardFlash.includes('flashed') && !bobHeardFlash.includes('flashBang'), 'Bob hears it go off right beside him, not across the field');
  await A.locator('.hitmarker').waitFor({ state: 'attached', timeout: 3000 }).then(
    () => check(true, 'Ann sees a hit marker as it goes off'),
    () => check(false, 'Ann sees a hit marker as it goes off'),
  );
  check((await A.getByTestId('flash').isDisabled()) && (await B.locator('.hp').innerText()).includes('100'), "Ann's flashbang recharges, and it did no damage (Bob still 100 HP)");
  await B.waitForTimeout(2500);
  const fading = Number(await B.getByTestId('flashed').evaluate((e) => getComputedStyle(e).opacity).catch(() => 0));
  check(fading > 0 && fading < 0.6, `the white fades (opacity ${fading.toFixed(2)} after 2.5 s)`);
  await B.getByTestId('flashed').waitFor({ state: 'detached', timeout: 4000 });
  check(true, 'and wears off');

  const fireBtn = A.getByTestId('fire');
  let annSawKill = null;
  await watchRed(B);
  await watchRed(A);
  for (let i = 1; i <= 4; i++) {
    await fireBtn.dispatchEvent('pointerdown');
    if (i === 1) {
      const [kick, tracer] = await Promise.all([
        A.locator('.gun-body.kick').waitFor({ timeout: 450 }).then(() => true, () => false),
        A.locator('line.tracer').waitFor({ timeout: 450 }).then(() => true, () => false),
      ]);
      check(kick && tracer, "Ann's gun recoils and fires a tracer into the crosshair");
      await A.screenshot({ path: join(out, 'ann-firing.png') });
    }
    if (i === 4) annSawKill = A.locator('.hitmarker[data-kill="true"]').waitFor({ state: 'attached', timeout: 5000 }).then(() => true, () => false);
    if (i < 4) {
      const hp = 100 - 25 * i;
      await B.locator('.hp').filter({ hasText: String(hp) }).waitFor({ timeout: 8000 });
      check(true, `Bob is at ${hp} HP after hit ${i}`);
      if (i === 2) check((await B.getByTestId('low-health').count()) === 0, 'No low health warning at 50 HP');
      if (i === 3) {
        check((await B.getByTestId('low-health').count()) === 1, 'At 25 HP the edges of his screen pulse red');
        await B.screenshot({ path: join(out, 'bob-low-health.png') });
      }
      if (i === 1) {
        const hurt = await B.getByText(/Hit by Ann/).textContent({ timeout: 5000 });
        check(/Hit by Ann's Blip(\. \d+ m)?$/.test(hurt ?? ''), `Bob is told who hit him and with what: "${hurt}"`);
        const marker = await A.locator('.hitmarker').getAttribute('data-kill');
        check(marker === 'false' && (await A.locator('.toast').count()) === 0, 'Ann sees only a hit marker, no popup');
        const annRed = await reds(A);
        await B.waitForTimeout(900);
        const red = await reds(B);
        check(red.peak >= 0.5 && red.now === 0 && annRed.peak === 0, `Bob's screen turns red and clears (up to ${red.peak.toFixed(2)}, then ${red.now}); Ann's stays clear`);
      }
    }
    await A.waitForTimeout(600); // past the pistol's 350 ms between shots
  }
  await B.getByTestId('eliminated').waitFor({ timeout: 8000 });
  const elim = await B.getByTestId('eliminated').textContent();
  check(/Eliminated by Ann/.test(elim ?? '') && /Blip/.test(elim ?? ''), 'Bob sees "Eliminated by Ann" and the gun');
  const cam = B.locator('img.killcam');
  await cam.waitFor({ timeout: 8000 });
  const src = await cam.getAttribute('src');
  check(src?.startsWith('data:image/jpeg;base64,') && src.length > 2000, `Bob sees the kill cam (${src?.length} chars)`);
  check((await gunInView(B)) === 0 && (await gunInView(A)) > 5000, "Bob's gun is out of view while he is down; Ann's isn't");
  await B.screenshot({ path: join(out, 'bob-eliminated.png') });
  check(await annSawKill, "Ann's hit marker turns red for the kill");
  const annSounds = await A.evaluate(() => window.__ltSounds.slice());
  const bobSounds = await B.evaluate(() => window.__ltSounds.slice());
  check(
    count(annSounds, 'go') === 1 && count(annSounds, 'gunshot:blip') === 4 && count(annSounds, 'impact') === 4 && count(annSounds, 'kill') === 1,
    `Ann hears the start, 4 gunshots, 4 impacts and the kill (${annSounds.join(' ')})`,
  );
  check(
    count(bobSounds, 'distantShot:blip') === 4 && count(bobSounds, 'hurt') === 3 && count(bobSounds, 'eliminated') === 1,
    `Bob hears Ann's 4 shots, 3 hits and his elimination (${bobSounds.join(' ')})`,
  );

  // Shooting a downed player is not counted, so it gets no hit marker (no impact sound).
  await fireBtn.dispatchEvent('pointerdown');
  await A.waitForTimeout(1200);
  const afterDown = await A.evaluate(() => window.__ltSounds.slice());
  check(
    count(afterDown, 'gunshot:blip') === 5 && count(afterDown, 'impact') === 4 && (await B.getByTestId('eliminated').count()) === 1,
    'A downed player cannot be hit again (no hit marker)',
  );

  say('Respawn');
  await B.getByTestId('eliminated').waitFor({ state: 'detached', timeout: 12000 });
  await B.locator('.hp').filter({ hasText: '100' }).waitFor({ timeout: 5000 });
  check((await B.getByTestId('low-health').count()) === 0, 'Bob respawned at 100 HP, with the red edges gone');
  await B.waitForFunction(() => window.__ltGun.ready, null, { timeout: 3000 }).then(() => check(true, 'and his gun comes back up'), () => check(false, 'and his gun comes back up'));
  await A.waitForTimeout(800);
  await fireBtn.dispatchEvent('pointerdown');
  await A.waitForTimeout(1000);
  const afterSpawn = await A.evaluate(() => window.__ltSounds.slice());
  check(
    count(afterSpawn, 'gunshot:blip') === 6 && count(afterSpawn, 'impact') === 4 && (await B.locator('.hp').innerText()).includes('100'),
    'Spawn protection blocks an instant hit (no hit marker, Bob still 100 HP)',
  );

  say('End of game');
  await A.getByLabel('Menu').click();
  await A.getByRole('button', { name: 'End game' }).click();
  await A.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  await B.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  const heading = await A.locator('h1').textContent();
  check(heading === 'Ann wins', `Scoreboard heading: "${heading}"`);
  const final = (await A.getByTestId('final').innerText()).replace(/\s+/g, ' ');
  check(final === 'Ann 1 kill Bob 0 kills', `The final score is on the first screen ("${final}")`);
  await A.getByRole('button', { name: 'Play again' }).waitFor({ timeout: 8000 });
  await scoreboardFits(A, 'winner', scoreboardParts(A, { host: true, kill: true }));
  await scoreboardFits(B, 'loser', scoreboardParts(B, { host: false }));
  await A.getByRole('button', { name: 'Stats' }).click();
  await B.getByRole('button', { name: 'Stats' }).click();
  const annRow = await A.locator('table.score tbody tr').first().innerText();
  const cells = annRow.split('\t').map((s) => s.trim());
  check(cells[0].endsWith('Ann') && cells[1] === '1' && cells[2] === '0' && cells[3] === '4', `Ann: 1 kill, 0 deaths, 4 hits (${cells.join(' | ')})`);
  const bobRow = await B.locator('table.score tbody tr').nth(1).innerText();
  const bc = bobRow.split('\t').map((s) => s.trim());
  check(bc[0].endsWith('Bob') && bc[1] === '0' && bc[2] === '1' && bc[3] === '0' && bc[4] === '0%', `Bob: 0 kills, 1 death, 0 hits from 1 shot (${bc.join(' | ')})`);
  await A.screenshot({ path: join(out, 'scoreboard.png') });

  await A.getByRole('button', { name: 'Close' }).click();

  say('Play again');
  await A.getByRole('button', { name: 'Play again' }).click();
  await B.getByText('Lobby').waitFor({ timeout: 8000 });
  check(true, 'Both players are back in the lobby');

  say('Round two: the SMG');
  await pickGun(A, 'Stinger');
  await B.locator('.gun-tag').filter({ hasText: 'Stinger' }).waitFor({ timeout: 8000 });
  check(true, "Ann switches to the SMG between rounds, and Bob sees it");
  await A.waitForFunction(() => !document.querySelector('button.btn-primary:disabled'), null, { timeout: 10000 });
  await A.getByRole('button', { name: 'Start game' }).click();
  await A.getByText('Get in position').waitFor({ state: 'detached', timeout: 15000 });
  await A.locator('.aim-name').filter({ hasText: 'Bob' }).waitFor({ timeout: 10000 });
  const before = await A.evaluate(() => window.__ltSounds.length);
  const bobHeard = await B.evaluate(() => window.__ltSounds.length);
  await watchRed(B);
  // Hold Fire: the SMG keeps firing until Bob is out (8 hits of 13).
  await fireBtn.dispatchEvent('pointerdown');
  const out2 = await B.getByTestId('eliminated').waitFor({ timeout: 6000 }).then(() => true, () => false);
  await fireBtn.dispatchEvent('pointerup');
  check(out2, 'Holding Fire with the SMG takes Bob out');
  await A.waitForTimeout(600);
  const s2 = (await A.evaluate(() => window.__ltSounds.slice())).slice(before);
  const b2 = (await B.evaluate(() => window.__ltSounds.slice())).slice(bobHeard);
  check(count(s2, 'gunshot:stinger') >= 8 && count(s2, 'impact') === 8 && count(s2, 'kill') === 1, `Ann's SMG fires automatically: ${count(s2, 'gunshot:stinger')} rounds, ${count(s2, 'impact')} hits, ${count(s2, 'kill')} kill`);
  check(count(b2, 'hurt') === 7 && count(b2, 'eliminated') === 1 && count(b2, 'distantShot:stinger') >= 8, `Bob takes 7 hits, then the eighth puts him out, and hears the SMG (${count(b2, 'hurt')} hits, ${count(b2, 'distantShot:stinger')} shots)`);
  const smgRed = await reds(B);
  check(smgRed.peak >= 0.5 && smgRed.perSecond <= 3, `Seven fast hits hold his screen red without strobing (${smgRed.perSecond} flashes in the busiest second)`);
  check((await A.locator('.ammo').innerText()).match(/^(\d+) \/ 30$/) !== null, `The SMG holds 30 rounds (${await A.locator('.ammo').innerText()})`);
  await A.screenshot({ path: join(out, 'ann-smg.png') });

  say('Grenades');
  await B.getByTestId('eliminated').waitFor({ state: 'detached', timeout: 12000 });
  await B.locator('.hp').filter({ hasText: '100' }).waitFor({ timeout: 5000 });
  await B.waitForTimeout(2200); // past Bob's spawn protection
  // Bob throws one at an empty room. Ann can't know where it's going, so she gets the warning.
  const annHeard = await A.evaluate(() => window.__ltSounds.length);
  await B.getByTestId('grenade').dispatchEvent('pointerdown');
  const annWarned = await A.getByTestId('grenade-warning').waitFor({ timeout: 3000 }).then(() => true, () => false);
  check(annWarned, 'Bob throws a grenade, and Ann gets the GRENADE warning');
  const annFuse = await A.waitForFunction((n) => window.__ltSounds.slice(n).includes('grenadeFuse'), annHeard, { timeout: 3000 }).then(() => true, () => false);
  const annBlast = await A.waitForFunction((n) => window.__ltSounds.slice(n).includes('grenadeBlast'), annHeard, { timeout: 5000 }).then(() => true, () => false);
  check(annFuse && annBlast, 'Ann hears the fuse beep, then it goes off somewhere else');
  await A.waitForTimeout(500);
  check((await A.locator('.hp').innerText()).includes('100') && (await B.locator('.hitmarker').count()) === 0, "Bob's grenade at an empty room does nothing (Ann still 100 HP, no hit marker)");
  const bobNade = B.getByTestId('grenade');
  const nadeCharging = (await bobNade.innerText()).trim();
  check((await bobNade.isDisabled()) && /^\d+ S$/.test(nadeCharging), `Bob's grenade is recharging ("${nadeCharging}")`);
  await A.getByTestId('grenade-warning').waitFor({ state: 'detached', timeout: 4000 });

  // Ann throws one with Bob in view, about 4 m away: within 5 m it takes 60.
  check((await A.locator('.frag-btn.armed').count()) === 1, "Ann's Grenade button lights up with Bob in range");
  const annBefore = await A.evaluate(() => window.__ltSounds.length);
  const bobBefore = await B.evaluate(() => window.__ltSounds.length);
  await A.getByTestId('grenade').dispatchEvent('pointerdown');
  await B.getByTestId('grenade-warning').waitFor({ timeout: 2000 });
  const warnedAt = Date.now();
  await A.screenshot({ path: join(out, 'ann-grenade.png') });
  await B.locator('.hp').filter({ hasText: '40' }).waitFor({ timeout: 6000 });
  const hitAfter = Date.now() - warnedAt;
  check(hitAfter >= 1000, `Bob gets the warning first, and the blast lands ${hitAfter} ms later at 40 HP (60 damage)`);
  const nadeToast = await B.getByText(/Grenade from Ann/).textContent({ timeout: 3000 }).catch(() => '');
  check(/^Grenade from Ann(\. \d+ m)?$/.test(nadeToast ?? ''), `Bob is told: "${nadeToast}"`);
  await B.screenshot({ path: join(out, 'bob-grenaded.png') });
  await A.waitForTimeout(400);
  const aNade = (await A.evaluate(() => window.__ltSounds.slice())).slice(annBefore);
  const bNade = (await B.evaluate(() => window.__ltSounds.slice())).slice(bobBefore);
  check(['grenadeThrow', 'grenadeBlast', 'impact'].every((x) => aNade.includes(x)) && (await A.locator('.hitmarker').count()) === 1, `Ann hears the throw, the blast and the impact, and sees a hit marker (${aNade.join(' ')})`);
  check(bNade.includes('grenadeFuse') && bNade.includes('grenadeHurt') && !bNade.includes('grenadeBlast'), `Bob hears the fuse, then the blast right on him (${bNade.join(' ')})`);
  check(await A.getByTestId('grenade').isDisabled(), "Ann's grenade recharges");

  await A.getByLabel('Menu').click();
  await A.getByRole('button', { name: 'End game' }).click();
  await A.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  await B.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  const row2 = await row(A, 'Ann');
  check(row2[1] === '1' && row2[3] === '8' && row2[6] === '1', `The database recorded 8 SMG hits, the kill and the grenade (${row2.join(' | ')})`);
  const hl = await A.locator('dialog .highlights').innerText().catch(() => '');
  check(/Longest hit/i.test(hl) && /Ann · \d+\.\d m/.test(hl) && /Stinger/.test(hl), `The highlights name Ann's longest hit and her gun (${hl.replace(/\s+/g, ' ')})`);
  const annCam = await A.getByTestId('last-kill').getAttribute('src').catch(() => null);
  check(annCam?.startsWith('data:image/jpeg;base64,') && (await B.getByTestId('last-kill').count()) === 0, "Ann's phone can't record video, so her scoreboard shows the photo of her last kill; Bob, with no kills, gets none");
  await A.screenshot({ path: join(out, 'scoreboard-round2.png'), fullPage: true });
  await A.getByRole('button', { name: 'Close' }).click();
  await A.getByRole('button', { name: 'Sticker' }).click();
  const sticker = await saveSticker(A, join(out, 'sticker-no-video.png'));
  check(sticker.of([255, 0, 255]) > 0.05 && sticker.clear() > 0.2, 'She can still make a sticker of it');
}

async function headshotMatch(A2, B2) {
  say('Headshots (a second match)');
  await startMatch(A2, B2);
  await A2.locator('.aim-name.head').filter({ hasText: 'Bob' }).waitFor({ timeout: 10000 });
  const lock = await A2.locator('.crosshair').getAttribute('data-lock');
  check(lock === 'head' && /HEAD/.test(await A2.locator('.aim-name').innerText()), `With the crosshair on Bob's head, it turns to HEAD (data-lock "${lock}")`);
  await A2.screenshot({ path: join(out, 'ann-head.png') });
  const fire2 = A2.getByTestId('fire');
  // Bob holds his phone sideways: the red has to fill that screen too.
  await B2.setViewportSize({ width: 844, height: 390 });
  await watchRed(B2);
  const sideways = B2.waitForFunction(() => Number(getComputedStyle(document.querySelector('[data-testid="hurt-red"]')).opacity) > 0.3, null, { timeout: 8000, polling: 'raf' })
    .then(() => B2.screenshot({ path: join(out, 'bob-red-landscape.png') }));
  await fire2.dispatchEvent('pointerdown');
  await B2.locator('.hp').filter({ hasText: '50' }).waitFor({ timeout: 8000 });
  check(true, 'One pistol headshot takes Bob to 50 HP (double damage)');
  await sideways;
  const headRed = await reds(B2);
  const cover = await B2.getByTestId('hurt-red').evaluate((e) => { const r = e.getBoundingClientRect(); return r.width === innerWidth && r.height === innerHeight; });
  check(headRed.peak > 0.75 && cover, `A headshot is redder than a body hit (up to ${headRed.peak.toFixed(2)}), and fills a sideways screen`);
  const headToast = await B2.getByText(/Headshot by Ann/).textContent({ timeout: 5000 }).catch(() => '');
  check(/^Headshot by Ann's Blip(\. \d+ m)?$/.test(headToast ?? ''), `Bob is told: "${headToast}"`);
  check((await A2.locator('.hitmarker').getAttribute('data-head')) === 'true', "Ann's hit marker shows the headshot crown");
  await A2.screenshot({ path: join(out, 'ann-headshot.png') });
  await A2.waitForTimeout(600);
  // Ann turns her phone too, and takes the second shot with her left thumb.
  await A2.setViewportSize({ width: 844, height: 390 });
  await A2.getByTestId('fire-left').click();
  await B2.getByTestId('eliminated').waitFor({ timeout: 8000 });
  await A2.locator('.feed-line').filter({ hasText: 'Ann eliminated Bob' }).waitFor({ timeout: 5000 });
  const sideScore = (await A2.getByTestId('score').innerText()).replace(/\s+/g, ' ');
  check(/^You 1 \d+:\d\d 0 Bob$/.test(sideScore), `Sideways, Ann's left Fire button gets the kill, and the score reads "${sideScore}"`);
  await A2.screenshot({ path: join(out, 'ann-sideways-kill.png') });
  const elim2 = await B2.getByTestId('eliminated').textContent();
  await B2.locator('img.killcam').waitFor({ timeout: 8000 });
  const downFits = await B2.getByTestId('eliminated').evaluate((c) => [...c.children].every((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; }));
  check(downFits, 'Sideways, the elimination photo sits beside the words and all of it fits');
  await B2.waitForTimeout(700);
  await B2.screenshot({ path: join(out, 'bob-eliminated-landscape.png') });
  check(/Eliminated by Ann/.test(elim2 ?? '') && /Blip headshot/.test(elim2 ?? ''), 'The second headshot takes Bob out, and he sees "Blip headshot"');
  await A2.waitForTimeout(400);
  const a2 = await A2.evaluate(() => window.__ltSounds.slice());
  const b2h = await B2.evaluate(() => window.__ltSounds.slice());
  check(count(a2, 'headshot') === 2 && count(a2, 'kill') === 1, `Ann hears the helmet ping on both, then the kill (${a2.join(' ')})`);
  check(count(b2h, 'hurtHead') === 1 && count(b2h, 'eliminated') === 1, `Bob hears a headshot hurt, then his elimination (${b2h.join(' ')})`);
  await A2.getByLabel('Menu').click();
  await A2.getByRole('button', { name: 'End game' }).click();
  await A2.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  const row3 = await row(A2, 'Ann');
  check(row3[1] === '1' && row3[3] === '2' && row3[5] === '2' && row3[6] === '0', `The scoreboard counts 2 hits, both headshots, and the kill (${row3.join(' | ')})`);
  const hl2 = await A2.locator('dialog .highlights').innerText().catch(() => '');
  check(/Most headshots/i.test(hl2) && /Ann · 2 headshots/.test(hl2), `The highlights give Ann the most headshots (${hl2.replace(/\s+/g, ' ')})`);
  await A2.screenshot({ path: join(out, 'scoreboard-headshots.png'), fullPage: true });
}

main();
