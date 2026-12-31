// The clips page, from the kill to the comments: Ann gets Bob, signs in and posts her clip. Bob is
// told on his own phone, watches it, upvotes and comments, and then removes it. Then a page full of
// clips: scrolling, the two orders, reporting, blocking, closing it, and the owner's review page.
import { join } from 'node:path';
import { firstKillWins } from './clips.mjs';
import { misfits } from './screens.mjs';

const NS = 'demo-laser-tag-default-rtdb', headers = { Authorization: 'Bearer owner' };
export const db = async (method, path, value) => {
  const r = await fetch(`http://127.0.0.1:9000/${path}.json?ns=${NS}`, { method, headers, body: value === undefined ? undefined : JSON.stringify(value) });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status}`);
  return r.json();
};
export const openClips = (open) => db('PUT', 'clips/open', open);
const WEEK_WORTH = 1_000_000;
const button = (page, name) => page.getByRole('button', { name, exact: true });

/** Waits for the clip on screen to play, and says which it is. */
const watching = (page, text) =>
  page.waitForFunction((text) => {
    const on = document.querySelector('[data-testid="feed-clip"][data-on]'), v = on?.querySelector('video');
    return on?.innerText.includes(text) && v && !v.paused && v.currentTime > 0.2 && { w: v.videoWidth, h: v.videoHeight, muted: v.muted };
  }, text, { timeout: 12000 }).then((h) => h.jsonValue(), () => null);

/** Signs in and joins, in the account sheet that has just opened. */
export async function join13(page, name) {
  const sheet = page.locator('dialog[open]').last();
  await sheet.getByRole('button', { name: 'Sign in with Google' }).click();
  const nickname = sheet.getByLabel('Nickname');
  await nickname.waitFor({ timeout: 15000 });
  const early = await sheet.getByRole('button', { name: 'Continue' }).isDisabled();
  await nickname.fill(name);
  await sheet.getByText("I'm 13 or older").click();
  await sheet.getByText('I accept the').click({ position: { x: 20, y: 8 } });
  return { early, go: () => sheet.getByRole('button', { name: 'Continue' }).click() };
}

export async function feedMatch(A, B, { app, check, say, out, startMatch }) {
  const fits = async (page, name, parts) => {
    const bad = await misfits(page, name, parts);
    check(bad.length === 0, bad.length ? `${name} doesn't fit:\n         ${bad.join('\n         ')}` : `${name} fits every screen: ${Object.keys(parts).map((k) => k.replace('*', '')).join(', ')}`);
  };
  await openClips(true);

  say('Posting a clip');
  for (const p of [A, B]) await p.addInitScript(() => { navigator.canShare = (d) => !!d?.files?.length; navigator.share = async (d) => { window.__shared = d; }; });
  await startMatch(A, B, { names: ['Ann', 'Bob'], setup: firstKillWins });
  for (let i = 0; i < 4; i++) {
    await A.getByTestId('fire').dispatchEvent('pointerdown');
    await A.waitForTimeout(550);
  }
  await A.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  await A.getByTestId('clip-video').first().waitFor({ timeout: 45000 });
  const card = A.locator('.clip-card');
  await fits(A, 'scoreboard-post', { 'the clip': card.locator('.clip-screen').first(), Share: card.getByRole('button', { name: 'Share' }), Post: card.getByRole('button', { name: 'Post' }), 'Play again': button(A, 'Play again'), Stats: button(A, 'Stats') });
  await card.getByRole('button', { name: 'Post' }).click();
  const sheet = A.locator('dialog[open]').first();
  const promise = await sheet.innerText();
  check(/Bob will be told and can remove it/.test(promise), 'Before posting, it says that Bob will be told and can remove it');
  await fits(A, 'post', { 'the clip*': sheet.locator('.clip-screen'), Caption: sheet.getByRole('button', { name: 'Caption' }), 'Post it': sheet.getByRole('button', { name: 'Post it' }), Close: sheet.getByRole('button', { name: 'Close' }) });
  await A.screenshot({ path: join(out, 'post-sheet.png') });
  await sheet.getByRole('button', { name: 'Post it' }).click();
  await A.getByRole('button', { name: 'Sign in with Google' }).waitFor({ timeout: 5000 });
  check(await A.locator('dialog[open]').last().getByText('never need one').isVisible(), 'It asks for a Google account now, and says playing never needs one');
  await A.screenshot({ path: join(out, 'post-signin.png') });
  const joining = await join13(A, 'Annie');
  check(joining.early, 'Continue waits for the age and the rules');
  await fits(A, 'join-account', { Nickname: A.getByLabel('Nickname'), 'the age*': A.getByText("I'm 13 or older") });
  await A.screenshot({ path: join(out, 'post-join.png') });
  await joining.go();
  await A.getByText("It's up").waitFor({ timeout: 45000 });
  check(true, 'After that it posts by itself');
  await A.screenshot({ path: join(out, 'posted.png') });
  await sheet.getByRole('button', { name: 'Share link' }).click();
  const link = await A.evaluate(() => window.__shared);
  const [id, up] = Object.entries(await db('GET', 'clips/public'))[0];
  check(link?.url?.endsWith(`/c/${id}`) && link.text === up.caption, `Share link shares ${link?.url?.replace(/^https?:\/\/[^/]+/, '')} with its caption`);
  check(up.name === 'Annie' && up.caption.length > 0 && !JSON.stringify(up).includes('Bob'), `The page has the nickname and the caption ("${up.caption}"), and not who was in it`);

  say('The player in it');
  await B.getByText('Annie posted a clip of you').waitFor({ timeout: 10000 });
  check(true, "Bob's scoreboard tells him that Annie posted a clip of him");
  await fits(B, 'clip-of-you', { Watch: button(B, 'Watch'), Remove: button(B, 'Remove'), Close: button(B, 'Close') });
  await B.screenshot({ path: join(out, 'clip-of-you.png') });
  await button(B, 'Watch').click();
  const first = await watching(B, 'Annie');
  check(first?.w === 540 && first.h === 960 && first.muted, `Watch opens it on the clips page, playing without sound (${first?.w}x${first?.h})`);
  await fits(B, 'feed', { Play: button(B, 'Play'), Top: button(B, 'Top'), New: button(B, 'New'), Account: button(B, 'Account'), 'the clip*': B.locator('[data-on] .reel-screen'), 'who posted it*': B.locator('[data-on] .reel-who'), Upvote: B.locator('[data-on]').getByRole('button', { name: /^Upvote/ }), Comments: B.locator('[data-on]').getByRole('button', { name: /^Comments/ }), Share: B.locator('[data-on]').getByRole('button', { name: 'Share' }), More: B.locator('[data-on]').getByRole('button', { name: 'More' }), Sound: B.locator('[data-on]').getByRole('button', { name: 'Sound on' }) });
  await B.locator('[data-on]').getByRole('button', { name: 'Sound on' }).click();
  check(await B.waitForFunction(() => { const v = document.querySelector('[data-on] video'); return !v.muted && !v.paused; }, null, { timeout: 4000 }).then(() => true, () => false), 'The sound button turns the sound on');
  await B.locator('[data-on] video').click();
  check(await B.waitForFunction(() => document.querySelector('[data-on] video').paused, null, { timeout: 3000 }).then(() => true, () => false), 'A tap on the clip pauses it');
  await B.locator('[data-on] video').click();

  await B.locator('[data-on]').getByRole('button', { name: /^Upvote/ }).click();
  await (await join13(B, 'Bobby')).go();
  await B.locator('[data-on]').getByRole('button', { name: 'Upvote, 1' }).waitFor({ timeout: 10000 });
  check((await db('GET', `clips/public/${id}/votes`)) === 1, 'An upvote asks Bob for an account, then counts');
  await B.locator('[data-on]').getByRole('button', { name: /^Comments/ }).click();
  await B.getByLabel('Your comment').fill('buy at cheats.com');
  await button(B, 'Send').click();
  await B.getByText("aren't allowed in a comment").waitFor({ timeout: 8000 });
  await B.getByLabel('Your comment').fill('I want a rematch');
  await button(B, 'Send').click();
  await B.locator('.comments').getByText('I want a rematch').waitFor({ timeout: 8000 });
  check((await B.getByLabel('Your comment').inputValue()) === '', 'A comment with a link is refused with a reason. A fine one goes up');
  await fits(B, 'comments', { 'the box': B.getByLabel('Your comment'), Send: button(B, 'Send'), Close: button(B, 'Close'), 'the comment*': B.locator('.comments li') });
  await B.screenshot({ path: join(out, 'comments.png') });
  await button(B, 'Close').click();

  await A.locator('dialog[open]').getByRole('link', { name: 'Watch it' }).click();
  await watching(A, 'Annie');
  check(await A.locator('[data-on]').getByRole('button', { name: 'Comments, 1' }).isVisible(), "Annie sees Bobby's upvote and comment on hers");

  await B.locator('[data-on]').getByRole('button', { name: 'More' }).click();
  await B.getByText("You're in this clip").waitFor({ timeout: 5000 });
  await button(B, 'Remove').click();
  await button(B, 'Remove it?').click();
  await A.getByText('This clip is gone').waitFor({ timeout: 10000 });
  check((await db('GET', 'clips/public')) === null && (await db('GET', `clips/private/${id}/state`)) === 'removed', "Bob removes it, and it's gone from Annie's screen too");

  say('A page full of clips');
  // The same video under many clips: what's tested here is the list.
  await A.goto(`${app}#/`);
  const file = await seedVideo();
  const now = Date.now(), week = Math.floor((now / 86_400_000 - 4) / 7);
  const made = Array.from({ length: 20 }, (_, i) => [`-Seed${String(i).padStart(8, '0')}`, { by: `seed-${i}`, name: `Player ${i}`, caption: `Clip number ${i}`, at: now - i * 60_000 * 60, secs: 8, votes: i * 70, comments: 0, rank: week * WEEK_WORTH + i * 70, file }]);
  await db('PATCH', 'clips/public', Object.fromEntries(made));
  await db('PATCH', 'clips/private', Object.fromEntries(made.map(([k, c]) => [k, { state: 'live', at: c.at, author: c.by, shooter: 's', target: 't' }])));
  const home = { 'your name': B.getByLabel('Your name'), 'Create game': button(B, 'Create game'), 'Game code': B.getByLabel('Game code'), Join: button(B, 'Join'), Clips: B.getByRole('link', { name: 'Clips' }), Practice: B.getByRole('link', { name: 'Practice' }), Help: button(B, 'Help'), Armory: B.getByRole('link', { name: 'Armory' }) };
  await B.goto(`${app}#/`);
  await home.Clips.waitFor({ timeout: 8000 });
  await fits(B, 'home-clips', home);
  await home.Clips.click();
  check(!!(await watching(B, 'Clip number 19')), 'Top starts with the most upvoted clip');
  const numbers = () => B.locator('[data-testid="feed-clip"]').evaluateAll((all) => all.map((e) => Number(/Clip number (\d+)/.exec(e.innerText)[1])));
  for (let i = 0; i < 25 && !(await B.getByText("That's all of them").count()); i++) {
    await B.locator('.reel-list').evaluate((e) => e.scrollBy({ top: e.clientHeight, behavior: 'instant' }));
    await B.waitForTimeout(120);
  }
  const top = await numbers();
  check(top.length === 20 && top.every((n, i) => n === 19 - i), `Scrolling loads the rest, in order (${top.length} clips)`);
  const videos = await B.locator('.reel video').count();
  check(videos <= 3, `Only the clips next to the one on screen load their video (${videos})`);
  await button(B, 'New').click();
  check(!!(await watching(B, 'Clip number 0')), 'New starts with the latest');
  await B.screenshot({ path: join(out, 'feed.png') });
  await B.setViewportSize({ width: 844, height: 390 });
  await B.waitForTimeout(300);
  await B.screenshot({ path: join(out, 'feed-sideways.png') });
  await B.setViewportSize({ width: 420, height: 860 });

  await B.locator('[data-on]').getByRole('button', { name: 'More' }).click();
  await button(B, 'Block Player 0').click();
  check(!!(await watching(B, 'Clip number 1')), "Blocking someone takes their clips away and shows the next");
  await B.locator('[data-on]').getByRole('button', { name: 'More' }).click();
  await button(B, 'Report').click();
  await B.screenshot({ path: join(out, 'report.png') });
  await button(B, "I'm in this clip").click();
  await B.getByText("It's hidden until the owner has looked at it").waitFor({ timeout: 8000 });
  check((await db('GET', `clips/public/${made[1][0]}`)) === null && (await db('GET', `clips/review/${made[1][0]}/why`)) === 'me', '"I\'m in this clip" hides it straight away, without an account');

  await button(B, 'Account').click();
  const acc = await B.locator('dialog[open]').innerText();
  check(/Player 0/.test(acc) && /Unblock/.test(acc) && (await B.getByLabel('Nickname').inputValue()) === 'Bobby', 'The account sheet has the nickname and who is blocked');
  await fits(B, 'account', { Nickname: B.getByLabel('Nickname'), Close: button(B, 'Close') });
  await B.screenshot({ path: join(out, 'account.png') });

  say('The owner');
  await A.goto(`${app}#/review`);
  const uid = await A.getByTestId('account-id').innerText();
  check(/Only the owner/.test(await A.locator('main').innerText()), 'The review page is closed to everyone else, and shows them their account id');
  await db('PUT', `clips/admins/${uid}`, true);
  await A.getByTestId('review-item').waitFor({ timeout: 8000 });
  check(/Someone says they are in it/.test(await A.getByTestId('review-item').innerText()), 'The owner sees the reported clip and why');
  await A.screenshot({ path: join(out, 'review.png') });
  await button(A, 'Approve').click();
  await A.getByText('Nothing to look at').waitFor({ timeout: 8000 });
  check((await db('GET', `clips/public/${made[1][0]}/caption`)) === 'Clip number 1', 'Approve puts it back');
  await button(A, 'Closed').click();
  await B.goto(`${app}#/clips/${made[3][0]}`);
  await B.reload();
  await B.getByText('Clips are closed').waitFor({ timeout: 8000 });
  await B.goto(`${app}#/`);
  await home['Create game'].waitFor();
  await B.waitForTimeout(500);
  check((await home.Clips.count()) === 0, 'Closing the page hides it, and its button on the home screen');
  for (const [path, words] of [['rules', /13 or older/], ['privacy', /No ads, no tracking/]]) {
    await B.goto(`${app}#/${path}`);
    check(await B.getByText(words).first().waitFor({ timeout: 8000 }).then(() => true, () => false), `The ${path} page opens`);
    await B.screenshot({ path: join(out, `${path}.png`), fullPage: true });
  }

  say('Clips of you: no');
  await openClips(true);
  await B.goto(`${app}#/`);
  await button(B, 'Create game').click();
  await button(B, 'Change game').click();
  await B.getByRole('group', { name: 'Clips of you' }).getByRole('button', { name: "Can't" }).click();
  await B.waitForFunction(() => document.querySelector('[aria-label="Clips of you"] [aria-pressed="true"]')?.textContent === "Can't", null, { timeout: 4000 });
  await B.screenshot({ path: join(out, 'settings-clips.png') });
  check(Object.keys((await db('GET', 'clips/optOut')) ?? {}).length === 1, 'The switch in the lobby is kept for the server');
}

/** Puts the last posted clip's kind of files in Storage under a name of its own. */
async function seedVideo() {
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'feed-'));
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=540x960:r=30', '-f', 'lavfi', '-i', 'sine=440', '-t', '5', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', join(dir, 'a.mp4')]);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', join(dir, 'a.mp4'), '-frames:v', '1', join(dir, 'a.jpg')]);
  for (const [kind, type, from] of [['.mp4', 'video/mp4', 'a.mp4'], ['.jpg', 'image/jpeg', 'a.jpg'], ['-wide.jpg', 'image/jpeg', 'a.jpg']]) {
    const r = await fetch(`http://127.0.0.1:9199/upload/storage/v1/b/demo-laser-tag.appspot.com/o?uploadType=media&name=${encodeURIComponent(`clips/seed${kind}`)}`, { method: 'POST', headers: { ...headers, 'content-type': type }, body: readFileSync(join(dir, from)) });
    if (!r.ok) throw new Error(`Storage said ${r.status}`);
  }
  return 'seed';
}
