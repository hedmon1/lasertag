// The buildings under the home page. Before anyone has posted, they show the game's examples. Then
// the day's top clips, where Ann upvotes one from second place to first. Also with yesterday's
// clips, with less motion, and on a phone without 3D.
import { join } from 'node:path';
import { addSamples } from '../../scripts/sample-clips.mjs';
import { db, join13, openClips } from './feed.mjs';
import { misfits } from './screens.mjs';

export async function homeMatch(A, B, { app, check, say, out, phones }) {
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const seen = (locator, ms = 5000) => locator.waitFor({ timeout: ms }).then(() => true, () => false);
  const side = (page) => page.locator('[data-testid="show-side"][data-on]');
  /** Scrolls to building `n` (0 is the first screen), however the page rests there. */
  const to = (page, n) => page.evaluate((n) => { const b = document.querySelector('.home-scroll'); b.scrollTo({ top: b.clientHeight * n, behavior: 'instant' }); }, n);
  /** The screens that are on: which video, whether it plays, and where it is. */
  const screens = (page) => page.evaluate(() => [...document.querySelectorAll('.show-screen')].flatMap((el, i) => {
    if (getComputedStyle(el).visibility === 'hidden') return [];
    const v = el.querySelector('video'), r = el.getBoundingClientRect();
    return [{ i, src: v?.currentSrc.split('/').pop() ?? '', playing: !!v && !v.paused && v.currentTime > 0.1, x: r.x, y: r.y, w: r.width, h: r.height, skewed: /matrix3d/.test(el.style.transform) }];
  }));
  /** Waits until building `n` is up and its clip plays. */
  const up = async (page, n, ms = 9000) => {
    for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(100)) {
      const on = await screens(page);
      if (on.length === 1 && on[0].i === n - 1 && on[0].playing) return on[0];
    }
    return null;
  };

  await db('PUT', 'clips/public', null);
  await openClips(false);
  say('How many play');
  await db('PUT', 'crowd/played', 9999);
  await db('PUT', 'crowd/games', 9999);
  const crowd = (page, text) => seen(page.getByTestId('crowd').getByText(text, { exact: true }));
  await A.goto(`${app}#/`);
  check((await crowd(A, '9,999 players')) && (await crowd(A, '9,999 games')) && (await crowd(A, '1 online')), 'The home page says how many have played, how many games, and that one is online');
  // As wide as it gets: from ten thousand up they're short.
  const wraps = [];
  for (const [w, h] of [[360, 640], [375, 553], [390, 664], [390, 844], [667, 331], [844, 340], [1280, 800]]) {
    await A.setViewportSize({ width: w, height: h });
    const lines = await A.getByTestId('crowd').evaluate((p) => new Set([...p.children].map((c) => Math.round(c.getBoundingClientRect().top))).size);
    if (lines !== 1) wraps.push(`${w}x${h}`);
  }
  check(wraps.length === 0, wraps.length ? `The numbers don't fit on one line at ${wraps.join(', ')}` : 'All three fit on one line on every screen');
  await A.setViewportSize({ width: 390, height: 844 });
  await db('PUT', 'crowd/games', 12480);
  check(await crowd(A, '12k games'), 'A game started elsewhere shows up by itself');
  await A.screenshot({ path: join(out, 'home-crowd.png') });
  await B.goto(`${app}#/`);
  check((await crowd(A, '2 online')) && (await crowd(B, '2 online')), 'Bob opens the game, and both see two');
  await B.goto(new URL('/preview.png', app).href);
  check(await crowd(A, '1 online'), 'He leaves, and it is one again');

  say('Before anyone posted');
  check(await seen(A.getByTestId('showcase'), 10000), 'There is something under the first screen');
  await A.setViewportSize({ width: 390, height: 664 });
  await button(A, 'Kill replays').click();
  await A.waitForTimeout(700);
  check((await screens(A)).length === 0, "The screen isn't on while the building goes up");
  await A.screenshot({ path: join(out, 'home-building.png') });
  const one = await up(A, 1);
  check(!!one && one.src === '1.mp4' && one.skewed, 'The first building goes up, and its replay plays on it');
  check(!!one && one.x > 0 && one.x + one.w < 390 && one.y > 40 && one.y + one.h < 560 && one.h > 180, `All of it is in view (${one && [one.w, one.h].map(Math.round).join('x')})`);
  check(await seen(side(A).getByText('Example')), 'It says that this is an example');
  await A.screenshot({ path: join(out, 'home-1.png') });
  await to(A, 2);
  check((await up(A, 2))?.src === '2.mp4', 'Scrolling on takes it apart and builds the second');
  await to(A, 3);
  check((await up(A, 3))?.src === '3.mp4', 'And the third');
  await to(A, 1);
  check(!!(await up(A, 1)), 'Scrolling back builds the first again');
  await button(side(A), 'Play').click();
  check(await A.waitForFunction(() => document.querySelector('.home-scroll').scrollTop < 5, null, { timeout: 4000 }).then(() => true, () => false), 'Play goes back up to Create game');

  say("Today's top clips");
  const samples = (votes) => [['Maya', 'Never fired back'], ['Sam', 'Lasted 6 seconds'], ['Jordan', 'Got you from 12 m']].map(([name, caption], i) => ({ name, caption, votes: votes[i] }));
  await addSamples(samples([5, 5, 2]));
  await openClips(true);
  await A.reload();
  await button(A, 'Top clips').click();
  check(await seen(A.getByRole('heading', { name: 'Top clips today' }), 8000), 'The title says that they are from today');
  const names = () => A.getByTestId('show-side').evaluateAll((all) => all.map((e) => e.querySelector('b').textContent));
  const before = await names();
  check(before[2] === '3. Jordan' && before.length === 3, `Three clips, most upvotes first (${before.join(', ')})`);
  await to(A, 2);
  const second = before[1].slice(3);
  check(!!(await up(A, 2)), "The second one's clip plays");
  await A.screenshot({ path: join(out, 'home-top.png') });
  const parts = { 'who posted it*': side(A).locator('.show-who'), Upvote: side(A).getByRole('button', { name: /^Upvote/ }), Watch: side(A).getByRole('button', { name: 'Watch' }), Share: side(A).getByRole('button', { name: 'Share' }) };
  const bad = await misfits(A, 'home-top', parts, { settle: async () => { await to(A, 2); await A.waitForTimeout(250); } });
  check(bad.length === 0, bad.length ? `The buttons don't fit:\n         ${bad.join('\n         ')}` : 'The buttons fit every screen');
  await to(A, 2);
  await side(A).getByRole('button', { name: 'Upvote, 5' }).click();
  const joining = await join13(A, 'Annie');
  await joining.go();
  check(await seen(side(A).getByRole('button', { name: 'Upvote, 6' }), 25000), 'Upvoting asks for an account the first time, and then counts');
  check((await side(A).getByRole('button', { name: 'Upvote, 6' }).getAttribute('aria-pressed')) === 'true', 'Her vote is marked');
  await A.reload();
  await button(A, 'Top clips').click();
  await A.getByTestId('show-side').first().waitFor({ timeout: 8000 });
  check((await names())[0] === `1. ${second}`, `With one more, it's in first place next time (${(await names()).join(', ')})`);
  await up(A, 1);
  await side(A).getByRole('button', { name: 'Watch' }).click();
  check(await seen(A.getByTestId('clips-page').getByText(second)), 'Watch opens it on the clips page');

  say('A quiet day, less motion, and no 3D');
  await db('PUT', 'clips/public', null);
  await addSamples(samples([3, 2, 1]), 2 * 86_400_000);
  const calm = await phones.bob.browser.newContext({ viewport: { width: 390, height: 664 }, reducedMotion: 'reduce' }).then((c) => c.newPage());
  await calm.goto(`${app}#/`);
  await button(calm, 'Top clips').waitFor({ timeout: 8000 });
  await calm.getByTestId('showcase').waitFor({ timeout: 8000 });
  check((await calm.getByRole('heading', { name: 'Top clips', exact: true }).count()) === 1, 'Without any from today, it shows the last ones, and says Top clips');
  await to(calm, 1);
  await calm.waitForTimeout(600);
  const still = await screens(calm);
  check(still.length === 1 && !still[0].playing, 'With less motion, the building is just there and nothing plays by itself');
  await calm.close();

  await B.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : real.call(this, kind, ...rest); };
  });
  await B.setViewportSize({ width: 390, height: 664 });
  await B.goto(`${app}#/`);
  await B.getByTestId('showcase').waitFor({ timeout: 8000 });
  await to(B, 1);
  const flat = await up(B, 1);
  check(!!flat && flat.h > 250 && (await B.locator('.show.flat').count()) === 1, 'Without 3D, the clip plays in a plain frame');
  await B.screenshot({ path: join(out, 'home-flat.png') });
  await db('PUT', 'clips/public', null);
  await openClips(false);
}
