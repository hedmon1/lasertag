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
 * a locator. A name ending in "*" only has to be visible (it isn't a button).
 */
export async function misfits(page, screen, parts, { shots = true } = {}) {
  const before = page.viewportSize();
  const problems = [];
  for (const { w, h, safe } of SIZES) {
    const at = `${w}x${h}`;
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(async ([t, r, b, l]) => {
      const s = document.documentElement.style;
      for (const [k, v] of Object.entries({ top: t, right: r, bottom: b, left: l })) s.setProperty(`--safe-${k}`, `${v}px`);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      for (const el of document.querySelectorAll('.page, .sheet-body')) el.scrollTop = 0;
    }, safe);
    for (const [name, locator] of Object.entries(parts)) {
      const p = await locator.first().evaluate((el, { w, h, safe, tap }) => {
        const b = el.getBoundingClientRect();
        const [t, r, bt, l] = safe;
        if (!b.width || !b.height) return 'is hidden';
        if (b.left < l - 0.5 || b.top < t - 0.5 || b.right > w - r + 0.5 || b.bottom > h - bt + 0.5) {
          return `is off screen (${[b.left, b.top, b.right, b.bottom].map(Math.round).join(', ')})`;
        }
        for (const [x, y] of [[0.5, 0.5], [0.08, 0.15], [0.92, 0.15], [0.08, 0.85], [0.92, 0.85]]) {
          const hit = document.elementFromPoint(b.left + b.width * x, b.top + b.height * y);
          if (!hit || !(el.contains(hit) || hit.contains(el))) return `is covered by ${hit?.className || hit?.tagName}`;
        }
        if (tap && Math.min(b.width, b.height) < tap) return `is too small to tap (${Math.round(b.width)}x${Math.round(b.height)})`;
        if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow === 'visible' && el.tagName !== 'INPUT') return 'has text running out of it';
        return null;
      }, { w, h, safe, tap: name.endsWith('*') ? 0 : MIN_TAP }, { timeout: 3000 }).catch((e) => `is missing (${e.message.split('\n')[0]})`);
      if (p) problems.push(`${at}: ${name.replace('*', '')} ${p}`);
    }
    const wide = await page.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('.page')].map((e) => e.scrollWidth - e.clientWidth)));
    if (wide > 0) problems.push(`${at}: the page scrolls sideways by ${wide} px`);
    if (shots) await page.screenshot({ path: join(out, `${screen}-${at}.png`) });
  }
  await page.evaluate(() => document.documentElement.removeAttribute('style'));
  await page.setViewportSize(before);
  return problems;
}

/** Everything on the scoreboard that has to be on its first screen. */
export function scoreboardParts(page, { host, kill }) {
  return {
    'the winner*': page.locator('h1'),
    'the score*': page.getByTestId('final'),
    Stats: page.getByRole('button', { name: 'Stats' }),
    Leave: page.getByRole('button', { name: 'Leave' }),
    ...(host && { 'Play again': page.getByRole('button', { name: 'Play again' }) }),
    ...(kill && { 'the last kill photo*': page.getByTestId('last-kill') }),
  };
}

/** Every menu, with the longest names allowed. Ann hosts, Bob joins from the link. */
export async function screensMatch(A, B, { app, check, say }) {
  const LONG = 'WWWWWWWWWWWWWWWW';
  const fits = async (page, screen, parts, opts) => {
    const bad = await misfits(page, screen, parts, opts);
    check(bad.length === 0, bad.length ? `${screen} doesn't fit:\n         ${bad.join('\n         ')}` : `${screen}: ${Object.keys(parts).map((k) => k.replace('*', '')).join(', ')}`);
  };
  const button = (page, name) => page.getByRole('button', { name, exact: true });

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
  };
  await fits(A, 'home', home);
  await A.getByLabel('Your name').fill(LONG);
  await A.getByLabel('Game code').fill('ZZZZ');
  await button(A, 'Join').click();
  await A.getByText('No game with code ZZZZ.').waitFor({ timeout: 10000 });
  await fits(A, 'home-error', { ...home, 'the error*': A.locator('.error') });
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
    Settings: button(page, 'Settings'),
    'the safety line*': page.locator('.hint'),
  });
  await A.getByText('Waiting for a second player').waitFor({ timeout: 8000 });
  await fits(A, 'lobby-alone', { ...lobby(A), 'Start game': button(A, 'Start game') });

  await B.goto(`${app}#/g/${code}`);
  await B.getByText('Join this game').waitFor({ timeout: 10000 });
  await B.getByLabel('Your name').fill(LONG.replaceAll('W', 'M'));
  await fits(B, 'join', { 'your name': B.getByLabel('Your name'), Join: button(B, 'Join'), Cancel: button(B, 'Cancel') });
  await button(B, 'Join').click();
  await B.getByText('Waiting for the host to start.').waitFor({ timeout: 10000 });
  await fits(A, 'lobby-host', { ...lobby(A), 'Start game': button(A, 'Start game') });
  await fits(B, 'lobby-guest', { ...lobby(B), 'the waiting note*': B.locator('.note') });
  await B.getByLabel('Rename').click();
  await fits(B, 'lobby-rename', { 'the name box': B.getByLabel('Your name'), Save: button(B, 'Save') });
  await button(B, 'Save').click();

  await button(A, 'Settings').click();
  const setting = (label) => A.getByRole('group', { name: label });
  await fits(A, 'settings', { Close: button(A, 'Close'), 'Game length': setting('Game length'), 'Kills to win': setting('Kills to win'), 'Respawn time': setting('Respawn time') });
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
  await A.getByLabel('Menu').click();
  await A.getByRole('button', { name: 'End game' }).click();
  await A.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  await B.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  await button(A, 'Play again').waitFor({ timeout: 8000 });
  await fits(A, 'scoreboard-long-names', scoreboardParts(A, { host: true }));
  await fits(B, 'scoreboard-guest', scoreboardParts(B, { host: false }));
}
