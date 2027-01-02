// Rounds, first to 3. Every kill stops both players. Whoever got it sees the
// replay at once and can save it, and then both start again together. Both cameras film a person,
// so either can win a round. At the end a saved kill has to survive closing the page.
import { join } from 'node:path';
import { misfits } from './screens.mjs';

export async function roundsMatch(A, B, { app, check, say, out }) {
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const seen = (locator, ms = 5000) => locator.waitFor({ timeout: ms }).then(() => true, () => false);
  const won = (page) => page.getByTestId('round-won'), lost = (page) => page.getByTestId('eliminated'), counting = (page) => page.getByTestId('round-count');
  const replay = (page) => won(page).getByTestId('killcam-replay');
  const heard = (page, name) => page.evaluate((n) => window.__ltSounds.filter((s) => s === n).length, name);
  const oneLine = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
  const health = async (page) => Number((await page.locator('.hp .num').innerText()).trim());
  const fits = async (page, screen, parts, opts) => {
    const bad = await misfits(page, screen, parts, opts);
    check(bad.length === 0, bad.length ? `${screen} doesn't fit:\n         ${bad.join('\n         ')}` : `${screen} fits every screen`);
  };
  /** One pull of the trigger, then the wait before the next. */
  const shoot = async (page) => {
    await page.getByTestId('fire').dispatchEvent('pointerdown');
    await page.getByTestId('fire').dispatchEvent('pointerup');
    await page.waitForTimeout(420);
  };
  /** Shoots until the other is down. Returns when that showed (the page's clock). */
  const takeOut = async (page, other) => {
    for (let i = 0; i < 12 && !(await lost(other).count()); i++) await shoot(page);
    await lost(other).waitFor({ timeout: 3000 });
  };
  const playing = (page, ms = 20000) => page.getByTestId('fire').and(page.locator(':enabled')).waitFor({ timeout: ms });

  say('Rounds in the lobby');
  await A.goto(`${app}#/`);
  await A.getByLabel('Your name').fill('Ann');
  await button(A, 'Create game').click();
  await A.waitForURL(/#\/g\/[A-Z]{4}$/, { timeout: 15000 });
  const code = A.url().split('/').pop();
  await B.goto(`${app}#/g/${code}`);
  await B.getByLabel('Your name').fill('Bob');
  await button(B, 'Join').click();
  await A.getByText('Bob').waitFor({ timeout: 10000 });
  await button(A, 'Change game').click();
  await button(A, 'Rounds').click();
  check(await seen(B.getByText('First to 5 rounds')) && await seen(B.getByText('One kill a round, 10 s break')), 'Ann picks Rounds: first to 5, with a 10 s break');
  const group = (name) => A.getByRole('group', { name });
  await fits(A, 'settings-rounds', { Close: button(A, 'Close'), Game: group('Game'), Rounds: group('Rounds to win'), Break: group('Break between rounds') });
  await group('Rounds to win').getByRole('button', { name: '3' }).click();
  await button(A, 'Close').click();
  check(await seen(B.getByText('First to 3 rounds')), 'Bob sees the host change it to 3');
  await A.waitForFunction(() => !document.querySelector('button.btn-primary:disabled'), null, { timeout: 10000 });
  for (const page of [A, B]) {
    // When the gun is live on each phone, and when a replay starts to play.
    await page.evaluate(() => {
      window.__live = [];
      window.__plays = [];
      window.__downs = [];
      let was = {};
      new MutationObserver(() => {
        const now = {
          live: !!document.querySelector('[data-testid="fire"]:enabled'),
          play: !!document.querySelector('[data-testid="killcam-replay"][data-on]'),
          down: !!document.querySelector('[data-testid="eliminated"]'),
        };
        if (now.live && !was.live) window.__live.push(Date.now());
        if (now.play && !was.play) window.__plays.push(Date.now());
        if (now.down && !was.down) window.__downs.push(Date.now());
        was = now;
      }).observe(document.body, { subtree: true, childList: true, attributes: true });
    });
  }
  await button(A, 'Start game').click();
  await Promise.all([playing(A), playing(B)]);
  check((await A.getByLabel('Time left').count()) === 0 && (await seen(A.getByLabel('You 0, Bob 0'))), 'The score is on screen instead of a clock');

  say('Round 1: Ann gets Bob');
  await A.getByText('Loading the AI').waitFor({ state: 'detached', timeout: 20000 });
  await B.getByText('Loading the AI').waitFor({ state: 'detached', timeout: 20000 });
  await A.waitForTimeout(1500); // some film from before the shots
  await shoot(B);
  await A.waitForTimeout(500);
  check((await health(A)) === 75, 'Bob hits Ann first');
  await takeOut(A, B);
  check(await seen(won(A).getByText('You win round 1'), 3000), 'Ann wins the round');
  check(await seen(won(A).locator('[data-on]'), 5000), 'The replay of it plays by itself');
  const [down, play] = [await B.evaluate(() => window.__downs[0]), await A.evaluate(() => window.__plays[0])];
  check(play - down < 2500, `It starts right after the kill (${((play - down) / 1000).toFixed(1)} s)`);
  // The picture has to move, then freeze with ELIMINATED on it. One picture a second, for a look at it.
  const print = () => replay(A).locator('canvas').evaluate((c) => {
    const s = document.createElement('canvas');
    s.width = 36;
    s.height = 64;
    const x = s.getContext('2d');
    x.drawImage(c, 0, 0, 36, 64);
    const px = x.getImageData(0, 0, 36, 64).data;
    let red = 0;
    for (let y = 36; y < 44; y++) for (let i = 4; i < 32; i++) if (px[(y * 36 + i) * 4] > 190 && px[(y * 36 + i) * 4 + 1] < 130 && px[(y * 36 + i) * 4 + 2] < 130) red++;
    return { sum: [...px].reduce((a, b) => (a * 31 + b) >>> 0, 7), red };
  });
  const prints = [];
  for (let i = 0; i < 5; i++) {
    prints.push(await print());
    await replay(A).screenshot({ path: join(out, `killcam-${i}.png`) });
    await A.waitForTimeout(350);
  }
  check(new Set(prints.map((p) => p.sum)).size >= 4 && prints.every((p) => p.red < 40), 'It moves');
  const said = await oneLine(lost(B));
  check(/Eliminated by Ann/i.test(said) && (await seen(lost(B).locator('img.killcam'))), 'Bob sees who got him, and the photo');
  const fired = await heard(A, 'gunshot:blip');
  await A.keyboard.press('Space');
  await B.keyboard.press('Space');
  check((await heard(A, 'gunshot:blip')) === fired && (await A.getByTestId('fire').isDisabled()), 'Nobody can fire in the break');
  await button(B, 'Continue').or(B.getByRole('button', { name: /^Continue/ })).first().click();
  check(await seen(won(A).getByText('Bob is ready')) && await seen(B.getByText('Waiting for Ann')), 'Bob taps Continue, and both see it');
  await won(A).getByRole('button', { name: 'Save' }).click();
  check(await seen(won(A).getByRole('button', { name: 'Saved' })), 'Ann saves the replay');
  await A.waitForFunction(() => Date.now() - window.__plays[0] > 7900, null, { timeout: 10000 });
  const end = await print();
  await replay(A).screenshot({ path: join(out, 'killcam-end.png') });
  check(end.red > 60, `It ends in slow motion, on ELIMINATED (${end.red})`);
  await won(A).getByRole('button', { name: /^Continue/ }).click();
  check(await seen(counting(A), 1500) && await seen(counting(B), 1500), 'With both done, the countdown starts straight away');
  check((await won(A).count()) === 0 && (await lost(B).count()) === 0, 'And the camera is back');
  await Promise.all([playing(A, 6000), playing(B, 6000)]);
  const [a, b] = await Promise.all([A, B].map((p) => p.evaluate(() => window.__live.at(-1))));
  check(Math.abs(a - b) < 250, `Round 2 starts on both phones together (${Math.abs(a - b)} ms apart)`);
  check((await health(A)) === 100 && (await health(B)) === 100, 'Both have full health again');
  check(/12 \/ 12/.test(await A.locator('.ammo').innerText()) || /^(\d+) \/ \1$/.test((await A.locator('.ammo').innerText()).trim()), `And a full gun (${await A.locator('.ammo').innerText()})`);

  say('Round 2: Bob gets Ann, and nobody taps Continue');
  await takeOut(B, A);
  await won(B).waitFor({ timeout: 4000 });
  await fits(A, 'round-lost', { Continue: lost(A).getByRole('button', { name: /^Continue/ }), 'the photo*': lost(A).locator('.killcam'), 'the score*': lost(A).getByTestId('versus'), 'who it was*': lost(A).locator('.title') });
  await fits(B, 'round-won', { Save: won(B).getByRole('button', { name: 'Save' }), Continue: won(B).getByRole('button', { name: /^Continue/ }), 'Menu*': won(B).getByLabel('Menu'), 'the score*': won(B).getByTestId('versus'), 'who won*': won(B).locator('.title') });
  await counting(A).waitFor({ timeout: 14000 });
  await A.screenshot({ path: join(out, 'round-count.png') });
  await Promise.all([playing(A, 6000), playing(B, 6000)]);
  const waited = await A.evaluate(() => window.__live.at(-1) - window.__downs.at(-1));
  check(waited > 11500 && waited < 14500, `The next round starts by itself (${(waited / 1000).toFixed(1)} s after the kill)`);
  check(await seen(A.getByLabel('You 1, Bob 1')), 'It is 1 all');

  /** Both tap Continue as soon as they can. */
  const goOn = async (winner, loser) => {
    await won(winner).getByRole('button', { name: /^Continue/ }).click();
    await lost(loser).getByRole('button', { name: /^Continue/ }).click();
    await Promise.all([playing(winner, 6000), playing(loser, 6000)]);
  };
  say('Rounds 3 and 4: Ann wins the match');
  await takeOut(A, B);
  await goOn(A, B);
  await takeOut(A, B);
  check(await seen(won(A).getByText('You win', { exact: true }), 4000), 'The last round says who won');
  check(await seen(won(A).locator('[data-on]'), 5000), 'The winning kill plays before the scoreboard');
  check(await won(A).getByRole('button', { name: /^Continue/ }).count() === 0, "There's no next round to wait for");
  await fits(A, 'match-won', { Save: won(A).getByRole('button', { name: 'Save' }), Scoreboard: won(A).getByRole('button', { name: 'Scoreboard' }) });
  await won(A).getByRole('button', { name: 'Scoreboard' }).click();
  await A.getByTestId('scoreboard').waitFor({ timeout: 3000 });
  check((await lost(B).count()) === 1, 'Tapping Scoreboard only skips it for you');
  await B.getByTestId('scoreboard').waitFor({ timeout: 14000 });
  const score = await oneLine(A.getByTestId('final'));
  check(/Ann 3 rounds Bob 1 round$/.test(score) && /ANN WINS/i.test(await A.locator('h1').innerText()), `Ann wins 3 rounds to 1 ("${score}")`);

  say('Saved replays');
  await A.getByTestId('clip-video').waitFor({ timeout: 60000 });
  await A.getByRole('button', { name: 'Replays (3)' }).click();
  await A.locator('dialog video').waitFor({ timeout: 5000 });
  check(await seen(A.locator('dialog').getByRole('button', { name: 'Save' })), "The last kill isn't saved yet, and can be");
  await A.locator('.clip-row button').nth(2).click();
  check(await seen(A.locator('dialog').getByRole('button', { name: 'Delete' })), 'The first one is');
  await A.reload();
  await A.getByTestId('scoreboard').waitFor({ timeout: 15000 });
  check(await seen(A.getByTestId('clip')), 'It is still there after closing the page');
  check(await seen(A.getByRole('button', { name: 'Replays (1)' })), 'The others are gone');
  const made = await seen(A.getByTestId('clip-video'), 60000);
  const seconds = made ? await A.getByTestId('clip-video').evaluate((v) => new Promise((r) => (v.duration ? r(v.duration) : v.addEventListener('loadedmetadata', () => r(v.duration))))) : 0;
  check(made && seconds > 6, `Its clip is made from the saved film (${seconds.toFixed(1)} s)`);
  await A.goto(`${app}#/`);
  await button(A, 'Kill replays').click();
  const first = A.locator('[data-testid="show-side"][data-on]');
  check(await seen(first.getByText('You got Bob'), 8000) && await seen(A.locator('.show-screen [data-on]'), 12000), "It's the first one under the home page too, and plays there");
  await A.waitForTimeout(1200);
  await A.screenshot({ path: join(out, 'home-saved.png') });
  await first.getByRole('button', { name: 'Open' }).click();
  await A.locator('dialog .clip-screen').waitFor({ timeout: 5000 });
  await A.locator('dialog').getByRole('button', { name: 'Delete' }).click();
  await A.locator('dialog').getByRole('button', { name: 'Delete it?' }).click();
  await A.locator('dialog').waitFor({ state: 'detached', timeout: 5000 });
  check(await seen(first.getByText('Example')), 'Deleted, an example takes its place');
  await A.goto(`${app}#/g/${code}`);
  await A.getByTestId('scoreboard').waitFor({ timeout: 15000 });
  await A.waitForTimeout(800);
  check((await A.getByTestId('clip').count()) === 0, 'Deleted ones stay deleted');
}
