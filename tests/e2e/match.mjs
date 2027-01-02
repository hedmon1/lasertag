// The game a new lobby starts as, with nothing changed. Whoever is hit is back after 3 seconds and
// the other plays on. Nothing stops for a replay: they're all on the scoreboard at the end.
import { join } from 'node:path';
import { db } from './feed.mjs';
import { misfits } from './screens.mjs';

const KILLS = 3;

export async function normalMatch(A, B, { app, check, say, out }) {
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const seen = (locator, ms = 5000) => locator.waitFor({ timeout: ms }).then(() => true, () => false);
  const down = B.getByTestId('eliminated');

  say('A match as it comes');
  await A.goto(`${app}#/`);
  await A.getByLabel('Your name').fill('Ann');
  await button(A, 'Create game').click();
  await A.waitForURL(/#\/g\/[A-Z]{4}$/, { timeout: 15000 });
  const code = A.url().split('/').pop();
  await B.goto(`${app}#/g/${code}`);
  await B.getByLabel('Your name').fill('Bob');
  await button(B, 'Join').click();
  await A.getByText('Bob').waitFor({ timeout: 10000 });
  check(await seen(B.getByText('10 min match')) && await seen(B.getByText('10 kills to win, 3 s respawn')), 'A new game is 10 kills to win, with a 3 s respawn');
  // When Bob goes down and when he's back, and whether anything ever covers Ann's camera.
  await B.evaluate(() => {
    window.__downs = [];
    let was = false;
    new MutationObserver(() => {
      const now = !!document.querySelector('[data-testid="eliminated"]');
      if (now && !was) window.__downs.push([performance.now()]);
      if (!now && was) window.__downs.at(-1).push(performance.now());
      was = now;
    }).observe(document.body, { subtree: true, childList: true });
  });
  await A.waitForFunction(() => !document.querySelector('button.btn-primary:disabled'), null, { timeout: 10000 });
  await button(A, 'Start game').click();
  const fire = A.getByTestId('fire');
  await fire.and(A.locator(':enabled')).waitFor({ timeout: 20000 });
  const { startAt } = await db('GET', `games/${code}/meta`), total = await db('GET', 'crowd/games');
  check((await db('GET', `crowd/counted/${code}`)) === startAt && total > 0, `The match is counted, once it has started (${total} so far)`);
  await A.getByText('Loading the AI').waitFor({ state: 'detached', timeout: 20000 });
  await A.evaluate(() => {
    window.__covered = 0;
    new MutationObserver(() => {
      if (document.querySelector('.cover, [data-testid="round-won"], [data-testid="killcam-replay"]') || document.querySelector('[data-testid="fire"]:disabled')) window.__covered++;
    }).observe(document.querySelector('.hud').parentElement, { subtree: true, childList: true, attributes: true });
  });

  for (let n = 1; n <= KILLS; n++) {
    for (let i = 0; i < 20 && !(await down.count()); i++) {
      await fire.dispatchEvent('pointerdown');
      await fire.dispatchEvent('pointerup');
      await A.waitForTimeout(420);
    }
    await down.waitFor({ timeout: 3000 });
    if (n === 1) check(await seen(down.getByText(/Back in [1-3] s/), 1500) && await seen(down.locator('img.killcam'), 2500), 'Bob sees how long until he is back, and the photo');
    await down.waitFor({ state: 'detached', timeout: 8000 });
    await B.locator('.hp').filter({ hasText: '100' }).waitFor({ timeout: 3000 });
  }
  const times = await B.evaluate(() => window.__downs.map(([a, b]) => b - a));
  check(times.length === KILLS && times.every((t) => t > 2400 && t < 4200), `Bob is back after 3 s each time (${times.map((t) => (t / 1000).toFixed(1)).join(', ')} s)`);
  check((await A.evaluate(() => window.__covered)) === 0, 'Ann plays on the whole time: nothing covers her camera');

  say('Every replay at the end');
  await A.waitForTimeout(1200); // the last one films a second more
  await A.getByLabel('Menu').click();
  await button(A, 'End game').click();
  await A.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  const replays = button(A, `Replays (${KILLS})`);
  check(await seen(replays), `The results have a button for all ${KILLS} replays`);
  await A.getByTestId('clip-video').waitFor({ timeout: 45000 });
  const tight = await misfits(A, 'scoreboard-replays', { 'the clip*': A.locator('.clip-card .clip-screen'), Replays: replays, Sticker: A.locator('.clip-card').getByRole('button', { name: 'Sticker' }), Stats: button(A, 'Stats'), 'Play again': button(A, 'Play again'), Leave: button(A, 'Leave') });
  check(tight.length === 0, tight.length ? `The results don't fit:\n         ${tight.join('\n         ')}` : 'They fit every screen with it');
  await replays.click();
  const row = A.locator('.clip-row button');
  check((await row.count()) === KILLS, 'The list has each of them');
  const lengths = [];
  for (let n = 0; n < KILLS; n++) {
    await row.nth(n).click();
    lengths.push(await A.waitForFunction((n) => {
      const v = document.querySelector('dialog video'), on = [...document.querySelectorAll('.clip-row button')].findIndex((b) => b.getAttribute('aria-pressed') === 'true');
      return on === n && v && !v.paused && v.currentTime > 0.3 && v.duration;
    }, n, { timeout: 45000 }).then((h) => h.jsonValue(), () => 0));
  }
  check(lengths.every((s) => s > 6), `And each one plays (${lengths.map((s) => s.toFixed(1)).join(', ')} s)`);
  await A.screenshot({ path: join(out, 'replays.png') });
  await A.locator('dialog').getByRole('button', { name: 'Save' }).click();
  check(await seen(A.locator('dialog').getByRole('button', { name: 'Delete' })), 'One can be saved there');
  check(await seen(B.getByTestId('scoreboard')) && (await B.getByTestId('clip').count()) === 0, 'Bob, with no kills, gets the results without replays');
}
