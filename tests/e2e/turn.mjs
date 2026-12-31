// Phones that get turned. The other matches film with a pretend webcam, whose picture is always
// wide. A phone's is tall while it's upright and changes shape when it's turned, so here the
// camera is a canvas that does the same. Both players can hit each other, too.
//
//   Ann hits Bob upright and sideways. Bob, sideways, takes her out with the SMG. Her page
//   reloads while she's down, and she's back in the match. Her camera stops, as it does when a
//   phone is locked, and starts again. She turns her phone and takes him out,
//   so the turn is in her clip. Bob turns his while holding Fire. They end 1 to 1, then fire in
//   the same moment in a Quick Draw.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const UPRIGHT = { width: 390, height: 664 }, SIDEWAYS = { width: 844, height: 340 };

/** In the page, before anything else: a camera in a grey room, filming someone 440 px tall. */
function pretendCamera() {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  const cam = (window.__camera = { sideways: innerWidth > innerHeight, person: true });
  const film = () => {
    const [w, h] = cam.sideways ? [1280, 720] : [720, 1280];
    if (canvas.width !== w) Object.assign(canvas, { width: w, height: h });
    ctx.fillStyle = '#8a8f96';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ff00ff';
    if (cam.person) ctx.fillRect(w / 2 - 80, h / 2 - 210, 160, 440);
    requestAnimationFrame(film);
  };
  film();
  navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(30);
}

/** How wide the person is for their height, at `s` seconds in a video file, and how tall (0 to 1). */
function shapeOf(file, s) {
  const [w, h] = [360, 640];
  const px = spawnSync('ffmpeg', ['-loglevel', 'error', '-ss', String(s), '-i', file, '-frames:v', '1', '-vf', `scale=${w}:${h}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e7 }).stdout;
  const xs = Array(w).fill(0), ys = Array(h).fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    if (px[i] > 200 && px[i + 1] < 60 && px[i + 2] > 200) xs[x]++, ys[y]++;
  }
  // Lines with a good part of the person in them: the crosshair and the gun cover some.
  const wide = xs.filter((n) => n > 40).length, tall = ys.filter((n) => n > 20).length;
  return { ratio: wide / Math.max(1, tall), tall: tall / h };
}

export async function turnMatch(A, B, { app, check, say, out, startMatch, pickGun, saveSticker, phones }) {
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const seen = (locator, ms = 5000) => locator.waitFor({ timeout: ms }).then(() => true, () => false);
  const oneLine = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
  const ammo = async (page) => Number((await page.locator('.ammo').innerText()).split('/')[0]);
  const sees = (page) => page.locator('.aim-name').waitFor({ timeout: 5000 });
  const shape = (page) => page.evaluate(() => { const v = window.__ltRig.video; return v.videoWidth > v.videoHeight ? 'wide' : 'tall'; });
  /** The screen turns first and the camera's picture a moment later, like a phone's. */
  const turn = async (page, sideways) => {
    await page.setViewportSize(sideways ? SIDEWAYS : UPRIGHT);
    await page.waitForTimeout(150);
    return page.evaluate((on) => new Promise((done) => {
      const { video, pipeline } = window.__ltRig, from = performance.now();
      video.addEventListener('resize', () => {
        const look = () => (pipeline.frames.some((f) => f.boxes.length) ? done(Math.round(performance.now() - from)) : performance.now() - from > 4000 ? done(null) : requestAnimationFrame(look));
        look();
      }, { once: true });
      window.__camera.sideways = on;
    }), sideways);
  };
  const toast = (page) => page.locator('.toast.bad').innerText({ timeout: 5000 });

  say('Turning the phone');
  for (const page of [A, B]) {
    await page.addInitScript(pretendCamera);
    await page.addInitScript(() => { navigator.canShare = undefined; });
    await page.setViewportSize(UPRIGHT);
  }
  await startMatch(A, B, { setup: () => pickGun(B, 'Stinger') });
  await Promise.all([sees(A), sees(B)]);
  check((await shape(A)) === 'tall', 'Upright, with a tall picture, both see each other');
  await A.getByTestId('fire').click();
  await B.locator('.hp').filter({ hasText: '75' }).waitFor({ timeout: 5000 });
  const upright = await toast(B);
  await B.locator('.toast.bad').waitFor({ state: 'detached', timeout: 5000 });
  const took = await turn(A, true);
  check((await shape(A)) === 'wide' && took !== null && took < 1000, `Turned, she sees Bob again after ${took} ms`);
  await A.getByTestId('fire-left').click();
  await B.locator('.hp').filter({ hasText: '50' }).waitFor({ timeout: 5000 });
  const sideways = await toast(B);
  check(upright === sideways && /\d m$/i.test(upright), `Bob is as far away either way ("${upright}" and "${sideways}")`);
  await A.waitForTimeout(600);
  await A.getByTestId('fire').click();
  await B.locator('.hp').filter({ hasText: '25' }).waitFor({ timeout: 5000 });

  say('Bob shoots back');
  await turn(B, true);
  await sees(B);
  const box = await B.getByTestId('fire-left').boundingBox();
  await B.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await B.mouse.down();
  const down = await seen(A.getByTestId('eliminated'), 8000);
  await B.mouse.up();
  check(down, 'Sideways, Bob holds the left Fire button and takes Ann out');
  check(await seen(A.locator('img.killcam')), 'Ann sees the photo from his sideways phone');

  say("Ann's page reloads while she's down");
  const clock = async (page) => { const [m, s] = (await page.locator('[data-testid="score"] .clock').innerText()).split(':').map(Number); return m * 60 + s; };
  await A.reload();
  check(await seen(A.getByTestId('score'), 15000), "She's back in the match");
  const back = await A.waitForFunction(() => !document.querySelector('[data-testid="eliminated"]') && /100/.test(document.querySelector('.hp')?.textContent ?? ''), null, { timeout: 10000 }).then(() => true, () => false);
  const score = (await oneLine(A.getByTestId('score'))).replace(/\d+:\d\d/, 'clock');
  check(back && score === 'You 0 clock 1 Bob', `She respawns on time, and the score is still there ("${score}")`);
  check(Math.abs((await clock(A)) - (await clock(B))) <= 1, 'Both clocks still agree');
  check((await B.locator('.toast, .cover').count()) === 0, 'Bob notices nothing');

  say('Her phone is locked for a moment');
  // The two things a phone does to the camera meanwhile: pause its picture, or end it.
  const paused = await A.evaluate(async () => { const { video } = window.__ltRig; video.pause(); await new Promise((r) => setTimeout(r, 500)); return video.paused; });
  await A.evaluate(() => { window.__before = window.__ltRig; window.__ltRig.camera.track.stop(); document.dispatchEvent(new Event('visibilitychange')); });
  const again = await A.waitForFunction(() => window.__ltRig !== window.__before && window.__ltRig.pipeline.frames.some((f) => f.boxes.length), null, { timeout: 8000 }).then(() => true, () => false);
  check(!paused && again && (await A.getByText('Camera unavailable').count()) === 0, 'The camera starts again by itself, and she sees Bob');

  say('A kill with the turn in its clip');
  await turn(A, false);
  await A.waitForFunction(() => window.__ltRecorder?.state === 'recording' && window.__ltRecorder.ring.length > 45, null, { timeout: 15000 });
  await A.waitForTimeout(1500); // past her respawn protection, and enough film from before the turn
  await turn(A, true);
  const turnedAt = await A.evaluate(() => performance.now());
  await A.getByTestId('fire').click();
  check(await seen(B.getByTestId('eliminated')), 'Ann turns her phone and takes Bob out');
  const since = Math.round((await A.evaluate(() => performance.now())) - turnedAt);

  say('Turning it while holding Fire');
  await B.getByTestId('eliminated').waitFor({ state: 'detached', timeout: 9000 });
  await B.evaluate(() => { window.__camera.person = false; });
  await B.waitForTimeout(800);
  const cdp = await phones.bob.context.newCDPSession(B);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const left = await B.getByTestId('fire-left').boundingBox();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: left.x + left.width / 2, y: left.y + left.height / 2 }] });
  await B.waitForTimeout(300);
  const holding = await ammo(B);
  await B.setViewportSize(UPRIGHT);
  await B.waitForTimeout(200);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await B.waitForTimeout(250);
  const let_go = await ammo(B);
  await B.waitForTimeout(700);
  check(holding < 30 && (await ammo(B)) === let_go && let_go > 0, `His thumb was on the left button, which upright doesn't have, and the gun still stops when he lets go (${holding}, then ${let_go} rounds)`);
  await B.evaluate(() => { window.__camera.sideways = false; });

  say('One kill each');
  await A.getByLabel('Menu').click();
  await button(A, 'End game').click();
  await Promise.all([A, B].map((p) => p.getByTestId('scoreboard').waitFor({ timeout: 8000 })));
  const finals = await Promise.all([A, B].map((p) => oneLine(p.getByTestId('final'))));
  check(/Ann 1 kill/.test(finals[0]) && /Bob 1 kill/.test(finals[0]), `Ann can still end the game after her reload, and it's 1 to 1 ("${finals[0]}", "${await oneLine(A.locator('h1'))}")`);
  await Promise.all([A, B].map((p) => p.getByTestId('clip-video').first().waitFor({ timeout: 60000 })));
  const files = {};
  for (const [name, page] of [['ann', A], ['bob', B]]) {
    await page.getByTestId('clip-video').first().click();
    await page.locator('dialog video').waitFor({ timeout: 5000 });
    const [saved] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.locator('dialog').getByRole('link', { name: 'Download' }).click()]);
    await saved.saveAs((files[name] = join(out, `turn-${name}.mp4`)));
    await button(page, 'Close').click();
  }
  // The person stands 160 by 440: 0.36 as wide as tall. She turned about half a second before the
  // shot, which is slowed down, so upright is early in the clip and sideways is after the shot.
  const before = shapeOf(files.ann, 1.3), after = shapeOf(files.ann, 3.6), bobs = shapeOf(files.bob, 0.5);
  const right = (s) => Math.abs(s.ratio - 160 / 440) < 0.05;
  check(since < 1900 && right(before) && right(after) && after.tall > before.tall * 1.5, `Nobody is stretched in her clip, before or after the turn (${before.ratio.toFixed(2)} and ${after.ratio.toFixed(2)} as wide as tall, ${Math.round(before.tall * 100)}% then ${Math.round(after.tall * 100)}% of the height)`);
  check(right(bobs), `Bob has his own clip, filmed sideways (${bobs.ratio.toFixed(2)})`);
  await A.locator('.clip-card').getByRole('button', { name: 'Sticker' }).click();
  const sticker = await saveSticker(A, join(out, 'turn-sticker.png'));
  check(sticker.of([255, 0, 255]) > 0.05 && sticker.clear() > 0.2, 'The sticker cuts him out of the wide picture');
  await A.locator('dialog').getByRole('button', { name: /Close|Back/ }).last().click();

  say('Both fire at once');
  await button(A, 'Play again').click();
  await button(A, 'Change game').click();
  await button(A, 'Quick Draw').click();
  await A.getByRole('group', { name: 'Rounds to win' }).getByRole('button', { name: '1' }).click();
  await button(A, 'Close').click();
  await B.evaluate(() => { window.__camera.person = true; });
  await Promise.all([A, B].map((p) => p.setViewportSize(SIDEWAYS)));
  await B.evaluate(() => { window.__camera.sideways = true; });
  await A.waitForFunction(() => !document.querySelector('button.btn-primary:disabled'), null, { timeout: 10000 });
  await button(A, 'Start game').click();
  for (const page of [A, B]) await button(page, 'Ready').click({ timeout: 10000 });
  // Each phone pulls its own trigger a set time after its own DRAW, so both hits are on their way
  // before either phone knows about the other's.
  const shots = await Promise.all([A, B].map((p) => p.evaluate(() => new Promise((done) => {
    const look = () => {
      if (!document.querySelector('.duel-call.draw')) return requestAnimationFrame(look);
      setTimeout(() => {
        document.querySelector('[data-testid="fire"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }));
        done(Date.now());
      }, 300);
    };
    look();
  }))));
  await Promise.all([A, B].map((p) => p.getByTestId('scoreboard').waitFor({ timeout: 12000 })));
  const won = await Promise.all([A, B].map((p) => oneLine(p.locator('h1'))));
  const rounds = (await oneLine(A.getByTestId('final'))).match(/\d+(?= round)/g);
  check(won[0] === won[1] && rounds?.map(Number).sort().join() === '0,1', `Fired ${Math.abs(shots[0] - shots[1])} ms apart, one of them wins and both phones agree ("${won[0]}", ${rounds?.join(' to ')})`);
}
