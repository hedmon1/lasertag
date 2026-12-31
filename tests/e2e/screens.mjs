// Checks that a menu fits one screen: every important button fully visible without scrolling,
// not covered, clear of the notch and big enough to tap, on small and normal phones both ways.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), 'out/screens');
mkdirSync(out, { recursive: true });

/** `safe` is the notch and home bar: top, right, bottom, left. */
export const SIZES = [
  { w: 375, h: 553, safe: [0, 0, 0, 0] }, // iPhone SE, Safari's bars showing
  { w: 390, h: 664, safe: [0, 0, 0, 0] }, // iPhone 14, Safari's bars showing
  { w: 390, h: 844, safe: [47, 0, 34, 0] }, // iPhone 14, as an app
  { w: 667, h: 331, safe: [0, 0, 0, 0] }, // iPhone SE sideways
  { w: 844, h: 340, safe: [0, 47, 21, 47] }, // iPhone 14 sideways
  { w: 1280, h: 800, safe: [0, 0, 0, 0] }, // laptop
];
const MIN_TAP = 40;

/**
 * What is wrong with this screen at every size, as text ([] when it fits). `parts` maps a name to
 * a locator. A name ending in "*" only has to be visible (it isn't a button). With `hud`, it also
 * checks that the middle of the view is clear and nothing sits on top of anything else. `settle` runs
 * at every size first.
 */
export async function misfits(page, screen, parts, { shots = true, hud = false, settle } = {}) {
  const before = page.viewportSize();
  const problems = [];
  // The 3D gun loads on its own, a moment after the screen, then comes up from below.
  if (hud) await gunReady(page);
  for (const { w, h, safe } of SIZES) {
    const at = `${w}x${h}`;
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(async ([t, r, b, l]) => {
      const s = document.documentElement.style;
      for (const [k, v] of Object.entries({ top: t, right: r, bottom: b, left: l })) s.setProperty(`--safe-${k}`, `${v}px`);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      for (const el of document.querySelectorAll('.page, .sheet-body')) el.scrollTop = 0;
    }, safe);
    await settle?.();
    for (const [name, locator] of Object.entries(parts)) {
      const p = await locator.first().evaluate((el, { w, h, safe, tap }) => {
        const b = el.getBoundingClientRect();
        const [t, r, bt, l] = safe;
        if (!b.width || !b.height) return 'is hidden';
        if (b.left < l - 0.5 || b.top < t - 0.5 || b.right > w - r + 0.5 || b.bottom > h - bt + 0.5) {
          return `is off screen (${[b.left, b.top, b.right, b.bottom].map(Math.round).join(', ')})`;
        }
        // A readout that lets taps through can't be probed this way (`hud` checks what overlaps it).
        const probes = getComputedStyle(el).pointerEvents === 'none' ? [] : [[0.5, 0.5], [0.08, 0.15], [0.92, 0.15], [0.08, 0.85], [0.92, 0.85]];
        for (const [x, y] of probes) {
          const hit = document.elementFromPoint(b.left + b.width * x, b.top + b.height * y);
          if (!hit || !(el.contains(hit) || hit.contains(el))) return `is covered by ${hit?.className || hit?.tagName}`;
        }
        if (tap && Math.min(b.width, b.height) < tap) return `is too small to tap (${Math.round(b.width)}x${Math.round(b.height)})`;
        const inside = document.createRange();
        inside.selectNodeContents(el);
        const c = inside.getBoundingClientRect();
        if ((c.right > b.right + 2 || c.left < b.left - 2) && getComputedStyle(el).overflow === 'visible' && el.tagName !== 'INPUT') return 'has text running out of it';
        return null;
      }, { w, h, safe, tap: name.endsWith('*') ? 0 : MIN_TAP }, { timeout: 3000 }).catch((e) => `is missing (${e.message.split('\n')[0]})`);
      if (p) problems.push(`${at}: ${name.replace('*', '')} ${p}`);
    }
    const wide = await page.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('.page')].map((e) => e.scrollWidth - e.clientWidth)));
    if (wide > 0) problems.push(`${at}: the page scrolls sideways by ${wide} px`);
    if (hud) problems.push(...(await page.evaluate(hudClashes)).map((p) => `${at}: ${p}`));
    if (shots) await page.screenshot({ path: join(out, `${screen}-${at}.png`) });
  }
  await page.evaluate(() => document.documentElement.removeAttribute('style'));
  await page.setViewportSize(before);
  return problems;
}

/** In the page: what gets in the way of aiming, or lands on a button or a readout. */
function hudClashes() {
  const all = (sel) => [...document.querySelectorAll(sel)].map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width && r.height);
  const name = ({ el }) => (el.getAttribute('aria-label') ?? el.innerText).replace(/\s+/g, ' ').trim() || el.className;
  const meet = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const fixed = all('.hud-chip, .hud-btn, .fire'); // buttons and readouts
  const notes = all('.feed-line, .toast, .grenade-warning, .aim-name, .stats, .duel-call'); // come and go
  const gun = gunPixels();
  const problems = [];
  const [aim] = all('.crosshair');
  if (aim) for (const x of [...fixed, ...notes]) if (meet(x.r, aim.r)) problems.push(`${name(x)} covers the crosshair`);
  if (gun) {
    if (gun.share < 0.02) problems.push(`the gun isn't drawn (${(gun.share * 100).toFixed(1)}% of the screen)`);
    if (gun.r.left < innerWidth / 2 || gun.r.top < innerHeight / 2) problems.push(`the gun leaves the bottom right quarter (from ${Math.round(gun.r.left)}, ${Math.round(gun.r.top)})`);
    if (aim && gun.covers(aim.r)) problems.push('the gun covers the crosshair');
  }
  fixed.forEach((a, i) => [...fixed.slice(i + 1), ...notes].forEach((b) => meet(a.r, b.r) && problems.push(`${name(b)} overlaps ${name(a)}`)));
  const [tag] = all('.aim-name');
  if (tag && all('.stats').some((x) => meet(x.r, tag.r))) problems.push('the results overlap the aim tag');
  for (const { r, el } of notes) if (r.left < 0 || r.right > innerWidth) problems.push(`${name({ el })} runs off the side`);
  return problems;

  /** What the 3D gun really paints: its edges on the screen, and how much of the screen it takes. */
  function gunPixels() {
    const canvas = document.querySelector('.gun canvas');
    if (!canvas) return null;
    window.__ltGun.draw(); // the pixels can only be read straight after drawing
    const gl = canvas.getContext('webgl2');
    const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const at = canvas.getBoundingClientRect(), k = at.width / w;
    const painted = (x, y) => px[((h - 1 - y) * w + x) * 4 + 3] > 0;
    let n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (painted(x, y)) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const covers = (r) => {
      for (let y = Math.max(0, Math.floor((r.top - at.top) / k)); y < Math.min(h, (r.bottom - at.top) / k); y++)
        for (let x = Math.max(0, Math.floor((r.left - at.left) / k)); x < Math.min(w, (r.right - at.left) / k); x++) if (painted(x, y)) return true;
      return false;
    };
    return { r: { left: at.left + x0 * k, top: at.top + y0 * k, right: at.left + x1 * k, bottom: at.top + y1 * k }, share: (n * k * k) / (innerWidth * innerHeight), covers };
  }
}

const gunReady = (page) => page.waitForFunction(() => !document.querySelector('.gun') || window.__ltGun?.ready, null, { timeout: 15000 });

/** How many pixels of the gun are on the screen right now. */
export const gunInView = (page) => page.evaluate(() => {
  window.__ltGun.draw(); // the pixels can only be read straight after drawing
  const gl = document.querySelector('.gun canvas').getContext('webgl2');
  const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
  const px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let n = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i]) n++;
  return n;
});

/** How often the gun is drawn in a second. */
const gunFrames = (page) => page.evaluate(async () => {
  const { model } = window.__ltGun, draw = model.draw;
  let n = 0;
  model.draw = (p) => (n++, draw.call(model, p));
  await new Promise((r) => setTimeout(r, 1000));
  delete model.draw;
  return n;
});

/** Everything on the scoreboard that has to be on its first screen. */
export function scoreboardParts(page, { host, kill }) {
  return {
    'the winner*': page.locator('h1'),
    'the score*': page.getByTestId('final'),
    Stats: page.getByRole('button', { name: 'Stats' }),
    Leave: page.getByRole('button', { name: 'Leave' }),
    ...(host && { 'Play again': page.getByRole('button', { name: 'Play again' }) }),
    ...(kill && { 'the last kill photo*': page.getByTestId('last-kill'), Sticker: page.getByRole('button', { name: 'Sticker' }) }),
  };
}

const LONG = 'WWWWWWWWWWWWWWWW';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const fitter = (check) => async (page, screen, parts, opts) => {
  const bad = await misfits(page, screen, parts, opts);
  check(bad.length === 0, bad.length ? `${screen} doesn't fit:\n         ${bad.join('\n         ')}` : `${screen}: ${Object.keys(parts).map((k) => k.replace('*', '')).join(', ')}`);
};
const SIDEWAYS = { width: 844, height: 340 };

/** The buttons under your thumbs. Upright there's one Fire button, sideways one for each thumb. */
const thumbs = (page) => ({
  FIRE: page.getByTestId('fire'),
  GRENADE: page.getByTestId('grenade'),
  FLASH: page.getByTestId('flash'),
  SCOPE: button(page, 'SCOPE'),
  RELOAD: button(page, 'RELOAD'),
});
async function twoFires(page) {
  await page.setViewportSize(SIDEWAYS);
  const side = await page.locator('.fire').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => (r.width ? (r.right < innerWidth / 2 ? 'left' : r.left > innerWidth / 2 ? 'right' : 'middle') : 'hidden')));
  await page.setViewportSize({ width: 390, height: 664 });
  const up = await page.getByTestId('fire-left').isVisible();
  return { side: side.sort().join(' and '), up };
}

/** What a phone's camera reads in the QR code on screen. */
export async function scanQr(page) {
  const box = await page.locator('.qr').boundingBox();
  const shot = (await page.screenshot({ clip: { ...box } })).toString('base64');
  return page.evaluate(async (b64) => {
    if (!('BarcodeDetector' in window)) return 'no QR reader in this browser';
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    return (await new BarcodeDetector({ formats: ['qr_code'] }).detect(img))[0]?.rawValue ?? 'nothing found';
  }, shot);
}

/** Every menu, with the longest names allowed. Ann hosts, Bob joins from the link. */
export async function screensMatch(A, B, { app, check, say }) {
  const fits = fitter(check);

  say(`Menus on one screen (${SIZES.map((s) => `${s.w}x${s.h}`).join(', ')})`);
  await A.goto(`${app}#/`);
  const home = {
    'the title*': A.locator('h1'),
    'your name': A.getByLabel('Your name'),
    'Create game': button(A, 'Create game'),
    'the code box': A.getByLabel('Game code'),
    Join: button(A, 'Join'),
    Armory: A.getByRole('link', { name: /^Armory/ }),
    Practice: A.getByRole('link', { name: 'Practice' }),
    Help: button(A, 'Help'),
    'the way down': button(A, 'Kill replays'),
  };
  await fits(A, 'home', home);
  await A.goto(`${app}#/vs/${encodeURIComponent(LONG)}`);
  await A.getByRole('heading', { name: `${LONG} wants a match` }).waitFor({ timeout: 5000 });
  await fits(A, 'challenge', { 'who sent it*': A.locator('h1'), 'your name': A.getByLabel('Your name'), Play: button(A, 'Play'), Home: button(A, 'Home') });
  await A.getByLabel('Your name').fill('Cat');
  await button(A, 'Play').click();
  await A.waitForURL(/#\/g\/[A-Z]{4}$/, { timeout: 15000 });
  check(await A.getByText('Waiting for player 2').waitFor({ timeout: 8000 }).then(() => true, () => false), 'Play on a challenge makes a game and opens its lobby');
  await button(A, 'Leave').click();
  await A.goto(`${app}#/vs/%E0%A4%A`);
  check(await A.getByRole('heading', { name: 'Someone wants a match' }).waitFor({ timeout: 5000 }).then(() => true, () => false), 'A broken challenge link still works, without a name');
  await button(A, 'Home').click();
  await A.getByLabel('Your name').fill(LONG);
  await A.getByLabel('Game code').fill('ZZZZ');
  await button(A, 'Join').click();
  await A.getByText('No game with code ZZZZ.').waitFor({ timeout: 10000 });
  // With an error up, the way down can wait below it.
  const { 'the way down': _, ...needed } = home;
  await fits(A, 'home-error', { ...needed, 'the error*': A.locator('.error') });
  await button(A, 'Help').click();
  await fits(A, 'help', { Close: button(A, 'Close') });
  await A.getByRole('link', { name: 'Range test' }).scrollIntoViewIfNeeded();
  check(await A.getByRole('link', { name: 'Range test' }).isVisible(), 'Help scrolls to the Range test');
  await button(A, 'Close').click();
  await A.locator('dialog').waitFor({ state: 'detached', timeout: 3000 });

  await button(A, 'Create game').click();
  await A.waitForURL(/#\/g\/[A-Z]{4}$/, { timeout: 15000 });
  const code = A.url().split('/').pop();
  const lobby = (page) => ({
    'the code*': page.getByLabel(`Game code ${code}`),
    Share: button(page, 'Share'),
    Leave: button(page, 'Leave'),
    'player 1*': page.locator('.list-item').nth(0),
    'player 2*': page.locator('.list-item').nth(1),
    'Change gun': page.getByRole('link', { name: /^Change gun/ }),
    [page === A ? 'Change game' : 'Settings']: button(page, page === A ? 'Change game' : 'Settings'),
    'the safety line*': page.locator('.hint'),
  });
  await A.getByText('Waiting for player 2').waitFor({ timeout: 8000 });
  await fits(A, 'lobby-alone', { ...lobby(A), 'QR code': button(A, 'QR code'), 'Start game': button(A, 'Start game') });
  await button(A, 'QR code').click();
  await fits(A, 'lobby-qr', { Close: button(A, 'Close'), 'the QR code*': A.locator('.qr'), 'the code*': A.locator('.scan .code-display') });
  check((await scanQr(A)) === `${new URL(app).origin}/#/g/${code}`, `The QR code scans as the link to join (${await scanQr(A)})`);

  await B.goto(`${app}#/g/${code}`);
  await B.getByText('Join this game').waitFor({ timeout: 10000 });
  await B.getByLabel('Your name').fill(LONG.replaceAll('W', 'M'));
  await fits(B, 'join', { 'your name': B.getByLabel('Your name'), Join: button(B, 'Join'), Cancel: button(B, 'Cancel') });
  await button(B, 'Join').click();
  await B.getByText('Waiting for the host to start.').waitFor({ timeout: 10000 });
  check(await A.locator('dialog').waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false), 'The QR code closes by itself once Bob is in');
  await fits(A, 'lobby-host', { ...lobby(A), 'Start game': button(A, 'Start game') });
  await fits(B, 'lobby-guest', { ...lobby(B), 'the waiting note*': B.locator('.note') });
  await B.getByLabel('Rename').click();
  await fits(B, 'lobby-rename', { 'the name box': B.getByLabel('Your name'), Save: button(B, 'Save') });
  await button(B, 'Save').click();

  await button(A, 'Change game').click();
  const setting = (label) => A.getByRole('group', { name: label });
  // Nonstop has the most on screen. rounds.mjs has the others.
  await button(A, 'Nonstop').click();
  await setting('Respawn time').waitFor({ timeout: 5000 });
  await fits(A, 'settings', { Close: button(A, 'Close'), Game: setting('Game'), 'Game length': setting('Game length'), 'Kills to win': setting('Kills to win'), 'Respawn time': setting('Respawn time') });
  await A.keyboard.press('Escape');
  await A.locator('dialog').waitFor({ state: 'detached', timeout: 3000 });

  await A.getByRole('link', { name: /^Change gun/ }).click();
  await A.waitForURL(/#\/armory/, { timeout: 8000 });
  for (const gun of ['Stinger', 'Triplet', 'Thumper', 'Boomstick', 'Longshot', 'Blip']) {
    await A.getByRole('button', { name: new RegExp(`^${gun} `) }).click();
    await fits(A, `armory-${gun.toLowerCase()}`, {
      Back: button(A, 'Back'),
      'the gun*': A.locator('.display-stage'),
      'its stats*': A.locator('.stats-list'),
      'Test fire': button(A, 'Test fire'),
      [gun === 'Blip' ? 'Equipped' : 'Equip']: A.locator('.display-actions .btn-primary'),
      'its tile': A.locator('.gun-tile.on'),
    }, { shots: gun === 'Longshot' });
  }
  await button(A, 'Back').click();

  await button(A, 'Start game').click();
  await A.getByText('Get in position').waitFor({ timeout: 10000 });
  await A.getByText('Get in position').waitFor({ state: 'detached', timeout: 12000 });

  say('The match on one screen, with every message up and the longest names');
  // Stand-ins for the messages, in the real styles: they only show for a moment in a real game.
  await A.evaluate((name) => {
    const hud = document.querySelector('.hud');
    const add = (to, cls, html) => to.insertAdjacentHTML('beforeend', `<div class="${cls} stand-in">${html}</div>`);
    for (let i = 0; i < 3; i++) add(document.querySelector('.feed'), 'feed-line', `<b>${name}</b> eliminated <b>${name}</b>`);
    add(hud, 'toast bad', `Headshot by ${name}'s Boomstick. 14 m`);
    add(hud, 'grenade-warning', 'Grenade');
    add(hud, 'aim-name head', `${name}<b> HEAD</b>`);
  }, LONG);
  await fits(A, 'match', { ...thumbs(A), 'Menu*': A.getByLabel('Menu'), 'health*': A.locator('.hp'), 'the clock*': A.locator('[aria-label="Time left"]:visible') }, { hud: true });
  await A.evaluate(() => document.querySelectorAll('.stand-in').forEach((e) => e.remove()));
  await A.setViewportSize(SIDEWAYS);
  const score = (await A.getByTestId('score').innerText()).replace(/\s+/g, ' ');
  check(/^You 0 \d+:\d\d 0 M+$/i.test(score), `Sideways, the score is either side of the clock ("${score}")`);
  await A.setViewportSize({ width: 420, height: 860 });
  check(!(await A.getByTestId('score').isVisible()) && (await A.getByLabel('Your kills').isVisible()), 'Upright, the clock and kills are in the corner as before');
  await A.getByLabel('Menu').click();
  await fits(A, 'match-menu', { Close: button(A, 'Close'), 'End game': button(A, 'End game'), Leave: button(A, 'Leave'), 'the AI switch*': A.getByText('Show what the AI sees') });
  await A.getByRole('button', { name: 'End game' }).click();
  await A.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  await B.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  await button(A, 'Play again').waitFor({ timeout: 8000 });
  await fits(A, 'scoreboard-long-names', scoreboardParts(A, { host: true }));
  await fits(B, 'scoreboard-guest', scoreboardParts(B, { host: false }));
}

/** Practice and the Range test: the same thumb buttons, all six guns, and both Fire buttons. */
export async function practiceMatch(A, _B, { app, check, say }) {
  const fits = fitter(check);
  say('Practice and the Range test on one screen');
  const practice = async (gun) => {
    await A.goto(`${app}#/`);
    await A.evaluate((g) => localStorage.setItem('lt.gun', g), gun);
    await A.goto(`${app}#/practice`);
    await A.locator('.aim-name').waitFor({ timeout: 15000 });
  };
  for (const gun of ['stinger', 'triplet', 'thumper', 'boomstick', 'longshot', 'blip']) {
    await practice(gun);
    await fits(A, `practice-${gun}`, { ...thumbs(A), 'Back*': A.getByRole('link', { name: 'Back' }), 'the gun name*': A.locator('.gun-chip'), 'Boxes*': A.locator('.boxes-chip'), 'the results*': A.locator('.stats') }, { hud: true });
  }
  const fires = await twoFires(A);
  check(fires.side === 'left and right' && !fires.up, `Sideways there's a Fire button on the ${fires.side}; upright just the one`);

  say('Two thumbs, one trigger');
  await practice('stinger');
  await A.setViewportSize(SIDEWAYS);
  const [left, right] = [A.getByTestId('fire-left'), A.getByTestId('fire')];
  const shots = () => A.evaluate(() => window.__ltSounds.filter((x) => x === 'gunshot:stinger').length);
  const press = (b, type, pointerId) => b.dispatchEvent(type, { pointerId });
  await press(left, 'pointerdown', 1);
  await A.waitForTimeout(450);
  const n1 = await shots();
  check(n1 >= 3, `The left Fire button fires the SMG (${n1} rounds)`);
  await press(right, 'pointerdown', 2);
  await press(left, 'pointerup', 1);
  await A.waitForTimeout(450);
  const n2 = await shots();
  check(n2 >= n1 + 3, `It keeps firing while the other thumb still holds (${n2} rounds)`);
  await press(right, 'pointerup', 2);
  await A.waitForTimeout(200);
  const n3 = await shots();
  await A.waitForTimeout(450);
  check((await shots()) === n3, `It stops when both let go (${n3} rounds)`);
  await button(A, 'SCOPE').dispatchEvent('pointerdown', { pointerId: 3 });
  await press(left, 'pointerdown', 1);
  await A.waitForTimeout(200);
  check((await button(A, 'SCOPE').getAttribute('aria-pressed')) === 'true' && (await shots()) > n3, 'You can hold Scope with one thumb and fire with the other');
  await press(left, 'pointerup', 1);
  await button(A, 'SCOPE').dispatchEvent('pointerup', { pointerId: 3 });
  await A.waitForFunction(() => document.querySelectorAll('.stats.log > div').length === 6, null, { timeout: 5000 });
  await fits(A, 'practice-results', { ...thumbs(A), 'the results*': A.locator('.stats') }, { hud: true });

  await gunMoves(A, { app, check, say, practice });

  await A.goto(`${app}#/range`);
  await A.getByText(/Person \d+% sure/).first().waitFor({ timeout: 15000 });
  await fits(A, 'range', { SCOPE: button(A, 'SCOPE'), RESET: button(A, 'RESET'), 'Back*': A.getByRole('link', { name: 'Back' }), 'the readings*': A.getByTestId('range-stats') }, { hud: true });
}

/** The gun coming up, dropping for the scope and swaying with the phone. */
async function gunMoves(A, { app, check, say, practice }) {
  say('The gun in your hands');
  await A.setViewportSize(SIDEWAYS);
  await practice('triplet');
  await gunReady(A);
  const up = await gunInView(A), calm = await gunFrames(A);
  check(up > 5000 && calm >= 10 && calm <= 45, `It comes up, then breathes at ${calm} frames a second (${up} pixels)`);
  await button(A, 'SCOPE').dispatchEvent('pointerdown', { pointerId: 1 });
  await A.waitForTimeout(500);
  const scoped = await gunInView(A), hidden = await gunFrames(A);
  check(scoped === 0 && hidden === 0, `Scope drops it out of view, and nothing is drawn (${scoped} pixels, ${hidden} frames)`);
  await button(A, 'SCOPE').dispatchEvent('pointerup', { pointerId: 1 });
  await gunReady(A);
  check((await gunInView(A)) > 5000, 'Letting go brings it back');

  // The phone turns left for a third of a second, then holds still.
  const [behind, after] = await A.evaluate(async () => {
    const muzzle = () => (window.__ltGun.draw(), window.__ltGun.model.muzzle()[0]);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const from = muzzle();
    let most = 0;
    for (let i = 0; i < 20; i++) {
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', { rotationRate: { alpha: 0, beta: 120, gamma: 0 } }));
      await wait(16);
      most = Math.max(most, muzzle() - from);
    }
    await wait(1000);
    return [most, muzzle() - from];
  });
  check(behind > 6 && behind < 40 && Math.abs(after) < 6, `Turning the phone left leaves it ${behind.toFixed(0)} px behind, and it catches up (${after.toFixed(1)} px)`);

  await A.emulateMedia({ reducedMotion: 'reduce' });
  await practice('triplet');
  await gunReady(A);
  const still = await gunFrames(A);
  await button(A, 'SCOPE').dispatchEvent('pointerdown', { pointerId: 1 });
  const gone = await gunInView(A);
  await button(A, 'SCOPE').dispatchEvent('pointerup', { pointerId: 1 });
  check(still === 0 && gone === 0 && (await gunInView(A)) > 5000, `With reduced motion it's drawn once and stays put, and Scope still hides it (${still} frames)`);
  await A.emulateMedia({ reducedMotion: null });

  // An iPhone asks about motion on the tap that starts a game, and the camera waits its turn.
  const phone = await A.context().newPage();
  await phone.addInitScript(() => {
    window.asked = [];
    DeviceMotionEvent.requestPermission = () => (window.asked.push('motion'), new Promise((r) => (window.answer = r)));
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => (window.asked.push('camera'), open(c));
  });
  await phone.goto(`${app}#/`);
  await phone.getByLabel('Your name').fill('Ann');
  const onHome = await phone.evaluate(() => window.asked.join(', '));
  await phone.getByRole('link', { name: 'Practice' }).click();
  await phone.locator('.crosshair').waitFor({ timeout: 8000 });
  await phone.waitForTimeout(700);
  const first = await phone.evaluate(() => window.asked.join(', '));
  await phone.evaluate(() => window.answer('denied'));
  await phone.waitForFunction(() => window.__ltGun?.ready, null, { timeout: 15000 });
  await phone.getByTestId('fire').dispatchEvent('pointerdown');
  const both = await phone.evaluate(() => window.asked.join(', '));
  check(onHome === '' && first === 'motion' && both === 'motion, camera', `A phone that has to ask does it on the Practice tap, then asks for the camera ("${both}")`);
  await phone.getByRole('link', { name: 'Back' }).click();
  await phone.getByRole('link', { name: 'Practice' }).click();
  await phone.waitForFunction(() => window.asked.filter((x) => x === 'camera').length === 2, null, { timeout: 8000 });
  check((await phone.evaluate(() => window.asked.filter((x) => x === 'motion').length)) === 1, 'After a no, it never asks again');
  await phone.close();
  // A tab in the background doesn't draw.
  await A.bringToFront();
}
