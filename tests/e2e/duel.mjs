// A Quick Draw duel, first to 2. Ann fires too early and loses round 1, then wins two with a hit.
// Both phones have to count, sound the horn at the same moment and agree on every result.
import { join } from 'node:path';
import { misfits } from './screens.mjs';

const BOB = 'MMMMMMMMMMMMMMMM';

export async function duelMatch(A, B, { app, check, say, out }) {
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const cover = (page) => page.getByTestId('duel-ready');
  const seen = (locator, ms = 5000) => locator.waitFor({ timeout: ms }).then(() => true, () => false);
  const heard = (page, name) => page.evaluate((n) => window.__ltSounds.filter((s) => s === n).length, name);
  const fits = async (page, screen, parts, opts) => {
    const bad = await misfits(page, screen, parts, opts);
    check(bad.length === 0, bad.length ? `${screen} doesn't fit:\n         ${bad.join('\n         ')}` : `${screen} fits every screen`);
  };
  const oneLine = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();

  say('Quick Draw in the lobby');
  await A.goto(`${app}#/`);
  await A.getByLabel('Your name').fill('Ann');
  await button(A, 'Create game').click();
  await A.waitForURL(/#\/g\/[A-Z]{4}$/, { timeout: 15000 });
  const code = A.url().split('/').pop();
  await B.goto(`${app}#/g/${code}`);
  await B.getByLabel('Your name').fill(BOB);
  await button(B, 'Join').click();
  await A.getByText(BOB).waitFor({ timeout: 10000 });
  await button(A, 'Change game').click();
  await button(A, 'Quick Draw').click();
  await A.getByRole('group', { name: 'Rounds to win' }).getByRole('button', { name: '2' }).click();
  await A.locator('.how').waitFor({ timeout: 3000 });
  await fits(A, 'settings-duel', { Close: button(A, 'Close'), Game: A.getByRole('group', { name: 'Game' }), Rounds: A.getByRole('group', { name: 'Rounds to win' }), 'how it works*': A.locator('.how') });
  await button(A, 'Close').click();
  check(await seen(B.getByText('First to 2, one hit wins')), 'Bob sees the host pick Quick Draw, first to 2');
  await button(B, 'Settings').click();
  check(await button(B, 'Match').isDisabled(), "Bob can read the settings but can't change them");
  await button(B, 'Close').click();
  await fits(A, 'lobby-duel', { Share: button(A, 'Share'), 'Change game': button(A, 'Change game'), 'the safety line*': A.locator('.hint'), 'Start game': button(A, 'Start game') });

  for (const page of [A, B]) {
    // When it became DRAW on each phone. They run on one computer, so its clock can compare them.
    await page.evaluate(() => {
      window.__draws = [];
      new MutationObserver(() => {
        const now = !!document.querySelector('.duel-call.draw');
        if (now && !window.__on) window.__draws.push(Date.now());
        window.__on = now;
      }).observe(document.body, { subtree: true, childList: true });
    });
  }

  say('Round 1: Ann fires too early');
  await button(A, 'Start game').click();
  check((await seen(cover(A), 8000)) && (await seen(cover(B), 8000)), 'Both are asked to stand back to back');
  await fits(A, 'duel-first', { Ready: button(A, 'Ready'), 'Menu*': A.locator('.duel-menu') });
  await button(A, 'Ready').click();
  check(await seen(B.getByText('Ann is ready')), 'Bob sees that Ann is ready');
  await A.waitForTimeout(3500);
  check((await A.getByTestId('duel-walk').count()) === 0, 'Nothing starts until both are ready');
  await button(B, 'Ready').click();
  await A.getByTestId('duel-walk').waitFor({ timeout: 5000 });
  await fits(A, 'duel-walk', { 'the count*': A.locator('.cover .big'), 'what to do*': A.locator('.cover .muted'), 'Menu*': A.locator('.duel-menu') });
  await A.keyboard.press('Space');
  await A.locator('.duel-call.wait').waitFor({ timeout: 14000 });
  check((await heard(A, 'countdown')) >= 9 && (await heard(B, 'countdown')) === 10, `The phones count the steps aloud (${await heard(A, 'countdown')} and ${await heard(B, 'countdown')})`);
  check((await B.getByTestId('duel-ready').count()) === 0, 'Pulling the trigger during the walk does nothing');
  await A.getByTestId('fire').dispatchEvent('pointerdown');
  await cover(B).waitFor({ timeout: 5000 });
  const early = [await oneLine(cover(A).locator('.duel-words')), await oneLine(cover(B).locator('.duel-words'))];
  check(/M+ wins round 1 You fired before DRAW/i.test(early[0]) && /You win round 1 Ann fired before DRAW/i.test(early[1]), `Firing before DRAW gives Bob the round ("${early[1].slice(0, 46)}")`);
  check((await heard(A, 'foul')) === 1 && (await heard(B, 'foul')) === 1 && (await heard(A, 'gunshot:blip')) === 0 && (await heard(A, 'horn')) === 0, 'Both hear the buzzer, the gun stays quiet and the horn never sounds');
  await fits(A, 'duel-foul', { Ready: button(A, 'Ready'), 'the score*': A.getByTestId('duel-score'), 'the words*': cover(A).locator('.title') });

  /** Both ready, the walk and the wait, up to DRAW on both phones. */
  const toDraw = async () => {
    await button(A, 'Ready').click();
    await button(B, 'Ready').click();
    await Promise.all([A, B].map((p) => p.locator('.duel-call.draw').waitFor({ state: 'attached', timeout: 25000 })));
  };

  say('Round 2: Ann hits');
  await toDraw();
  const [a, b] = await Promise.all([A, B].map((p) => p.evaluate(() => window.__draws.at(-1))));
  // The server is this computer too, so a phone whose clock is right is 0 ms off.
  const off = await Promise.all([A, B].map((p) => p.evaluate(async () => Math.round((await import('/src/net/firebase.ts')).serverNow() - Date.now()))));
  check(off.every((ms) => Math.abs(ms) <= 25), `Both phones have the server's time (${off.join(' and ')} ms off)`);
  check(Math.abs(a - b) < 120, `DRAW comes at the same moment on both phones (${Math.abs(a - b)} ms apart)`);
  check((await heard(A, 'horn')) === 1 && (await heard(B, 'horn')) === 1, 'The horn sounds on both');
  // Bob's camera films an empty room.
  await B.getByTestId('fire').dispatchEvent('pointerdown');
  await B.getByTestId('fire').dispatchEvent('pointerdown');
  await A.waitForTimeout(600);
  check((await heard(B, 'gunshot:blip')) === 1, 'One shot per pull, then a wait: a second pull straight away does nothing');
  check((await cover(A).count()) === 0, "Bob's miss doesn't end the round");
  await A.evaluate(() => document.querySelector('.hud').insertAdjacentHTML('beforeend', '<div class="duel-call draw stand-in" style="animation:none">Draw</div>'));
  await fits(A, 'duel-draw', { FIRE: A.getByTestId('fire'), 'the call*': A.locator('.duel-call.stand-in') }, { hud: true });
  await A.evaluate(() => document.querySelector('.stand-in').remove());
  check((await A.getByTestId('grenade').count()) + (await A.getByTestId('flash').count()) + (await button(A, 'SCOPE').count()) === 0, 'No grenades, flashbangs or scope');
  await A.getByTestId('fire').dispatchEvent('pointerdown');
  await cover(B).waitFor({ timeout: 5000 });
  await cover(A).waitFor({ timeout: 3000 }); // it comes up a moment later, so Ann sees her hit land
  const how = [await oneLine(cover(A).locator('.duel-how')), await oneLine(cover(B).locator('.duel-how'))];
  check(how[0] === how[1] && /^\d+\.\d\d s after DRAW, \d+ m$/.test(how[0]), `Both see how fast it was ("${how[0]}")`);
  check((await oneLine(cover(B).locator('.title'))).toUpperCase() === 'ANN WINS ROUND 2' && (await heard(B, 'eliminated')) === 1, 'One hit wins the round');
  check(await seen(cover(B).locator('.killcam')), 'Bob sees the shot that got him');
  await B.waitForTimeout(3500);
  check(await cover(B).locator('.killcam').isVisible(), "It's still there once he's back up");
  await fits(B, 'duel-lost', { Ready: button(B, 'Ready'), 'the photo*': cover(B).locator('.killcam'), 'the score*': B.getByTestId('duel-score') });
  await fits(A, 'duel-won', { Ready: button(A, 'Ready'), 'the time*': cover(A).locator('.duel-how'), 'the score*': A.getByTestId('duel-score') });

  say('Round 3: Ann hits again and wins');
  await toDraw();
  await A.getByTestId('fire').dispatchEvent('pointerdown');
  check(await seen(cover(A).getByText('You win round 3')), 'The last round shows its result first');
  check((await button(A, 'Ready').count()) === 0, "There's no round 4 to get ready for");
  await A.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  await B.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  const score = await oneLine(A.getByTestId('final'));
  check(/Ann 2 rounds M+ 1 round$/.test(score) && (await A.locator('h1').innerText()).toUpperCase() === 'ANN WINS', `Ann wins 2 rounds to 1 ("${score.slice(0, 14)}")`);
  await A.getByTestId('clip-video').waitFor({ timeout: 60000 });
  const clip = await oneLine(A.locator('.clip-side p'));
  check(/after DRAW$/.test(clip) && (await A.locator('.clip-side h2').innerText()).toUpperCase() === 'FINAL KILL', `The clip says how fast it was ("${clip.slice(17)}")`);
  await A.evaluate(() => { navigator.canShare = undefined; });
  await A.getByTestId('clip-video').click();
  await A.locator('dialog video').waitFor({ timeout: 5000 });
  const [saved] = await Promise.all([A.waitForEvent('download', { timeout: 8000 }), A.locator('dialog').getByRole('link', { name: 'Save' }).click()]);
  await saved.saveAs(join(out, 'duel.mp4'));
  // Bob fired once in round 2 and not at all in round 3.
  const captions = async () => {
    await A.locator('dialog').getByRole('button', { name: 'Caption' }).click();
    const list = await A.locator('.caption-picks button').allInnerTexts();
    await button(A, 'Close').last().click();
    return list;
  };
  const third = await captions();
  await A.locator('.clip-row button').nth(1).click();
  const second = await captions();
  check(third.includes('Never got a shot off') && !second.includes('Never got a shot off') && second.includes('Took a shot and missed'), `The captions know who fired in which round (${second.join(' | ')})`);
  await button(A, 'Close').click();
  await button(A, 'Stats').click();
  const cells = (await A.locator('table.score tbody tr').first().innerText()).split('\t').map((c) => c.trim());
  check(cells[1] === '2' && cells[2] === '1' && /^\d+\.\d\d s$/.test(cells[3]), `Stats has rounds, early shots and the best draw (${cells.slice(1).join(' | ')})`);
  await fits(A, 'duel-stats', { Close: button(A, 'Close'), 'the table*': A.locator('table.score') });
  await button(A, 'Close').click();

  say('Again');
  await button(A, 'Play again').click();
  await button(A, 'Start game').waitFor({ timeout: 8000 });
  check(await A.getByText('First to 2, one hit wins').isVisible(), 'Play again keeps Quick Draw');
  await button(A, 'Start game').click();
  await cover(A).waitFor({ timeout: 8000 });
  check((await oneLine(cover(A).locator('.title'))).toUpperCase() === 'QUICK DRAW' && (await button(A, 'Ready').isEnabled()), 'The next duel starts clean');
  await A.locator('.duel-menu').click();
  await button(A, 'End game').click();
  check(await seen(B.getByTestId('scoreboard'), 8000), 'The host can end a duel from the menu');
}
