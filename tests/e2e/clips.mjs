// The kill replay, for real: Ann wins on her first kill, the clip is made on her scoreboard, and
// the saved file is opened with ffprobe and ffmpeg. Then a second round, won with a grenade.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { misfits } from './screens.mjs';

const out = join(dirname(fileURLToPath(import.meta.url)), 'out');
mkdirSync(out, { recursive: true });
const DB = 'http://127.0.0.1:9000';
const NAMESPACE = 'demo-laser-tag-default-rtdb';

/** The first kill wins. The lobby doesn't go that low, so this goes straight to the emulator. */
async function firstKillWins(code) {
  const r = await fetch(`${DB}/games/${code}/meta/rules.json?ns=${NAMESPACE}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify({ killLimit: 1 }) });
  if (!r.ok) throw new Error(`The emulator refused the kill limit: ${r.status}`);
}

/** The kill photos still in the database. */
const photosLeft = (code) => fetch(`${DB}/games/${code}/killcams.json?ns=${NAMESPACE}`, { headers: { Authorization: 'Bearer owner' } }).then((r) => r.json());

/** The streams of a video file, by type. */
function probe(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]);
  const { streams = [], format = {} } = JSON.parse(r.stdout.toString() || '{}');
  return { video: streams.find((s) => s.codec_type === 'video'), audio: streams.find((s) => s.codec_type === 'audio'), count: streams.length, seconds: Number(format.duration) };
}

/** How much of the picture at `s` seconds is this colour, 0 to 1, between `top` and `bottom` (0 to 1). */
function share(file, s, [r, g, b], [top, bottom] = [0, 1]) {
  const [w, h] = [180, 320];
  const px = spawnSync('ffmpeg', ['-loglevel', 'error', '-ss', String(s), '-i', file, '-frames:v', '1', '-vf', `scale=${w}:${h}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e7 }).stdout;
  const [y0, y1] = [Math.round(top * h), Math.round(bottom * h)];
  let n = 0;
  for (let i = y0 * w * 3; i < y1 * w * 3; i += 3) if (Math.abs(px[i] - r) < 45 && Math.abs(px[i + 1] - g) < 45 && Math.abs(px[i + 2] - b) < 45) n++;
  return n / (w * (y1 - y0));
}
const PERSON = [255, 0, 255], YELLOW = [255, 210, 62], RED = [255, 77, 77], LIME = [198, 255, 58], NIGHT = [11, 10, 31];

/** The loudest and the average level of the sound, in dB. */
function loudness(file) {
  const log = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'volumedetect', '-vn', '-f', 'null', '-']).stderr.toString();
  return { max: Number(/max_volume: (\S+)/.exec(log)?.[1]), mean: Number(/mean_volume: (\S+)/.exec(log)?.[1]) };
}

const ready = (page) => page.getByTestId('clip-video').first().waitFor({ timeout: 45000 });
const playing = (page, where) => page.waitForFunction((where) => {
  const v = document.querySelector(where);
  return v && !v.paused && v.currentTime > 0.3 && { muted: v.muted, w: v.videoWidth, h: v.videoHeight };
}, where, { timeout: 8000 }).then((h) => h.jsonValue(), () => null);

export async function clipMatch(A, B, { app, check, say, startMatch }) {
  say('Kill replays');
  // A share sheet that hands over what it was given, like a phone's.
  await A.addInitScript(() => {
    navigator.canShare = (d) => !!d?.files?.length;
    navigator.share = async (d) => { window.__shared = d; };
  });
  const code = await startMatch(A, B, { names: ['Ann', 'Bartholomew Wong'], setup: firstKillWins });
  await A.waitForFunction(() => window.__ltRecorder?.state === 'recording' && window.__ltRecorder.ring.length > 45, null, { timeout: 15000 });
  const [size, waiting] = await A.evaluate(() => [window.__ltRecorder.size, window.__ltRecorder.ring.length]);
  check(waiting > 45, `Ann's phone keeps the last seconds of her camera (${waiting} pictures so far, size ${size})`);
  // When the kill lands and when the scoreboard comes up, on Ann's own clock.
  await A.evaluate(() => {
    const seen = (window.__seen = {});
    const look = () => {
      if (window.__ltSounds.includes('kill')) seen.kill ??= performance.now();
      if (document.querySelector('[data-testid="scoreboard"]')) seen.board ??= performance.now();
      else requestAnimationFrame(look);
    };
    look();
  });
  // What Bob sees from the moment he's down: how long each thing is on his screen.
  await B.evaluate(() => {
    const seen = (window.__seen = {});
    const look = () => {
      const now = performance.now();
      for (const [name, sel] of [['down', '[data-testid="eliminated"]'], ['photo', 'img.killcam'], ['board', '[data-testid="scoreboard"]']]) {
        if (document.querySelector(sel)) (seen[name] ??= [now, now])[1] = now;
      }
      if (!seen.board) requestAnimationFrame(look);
    };
    look();
  });
  for (let i = 0; i < 4; i++) {
    await A.getByTestId('fire').dispatchEvent('pointerdown');
    await A.waitForTimeout(550);
  }
  await B.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  const bob = await B.evaluate(() => { const { down, photo, board } = window.__seen; return { down: down && Math.round(down[1] - down[0]), photo: photo && Math.round(photo[1] - photo[0]), after: photo && down && Math.round(photo[0] - down[0]), board: board && down && Math.round(board[0] - down[0]) }; });
  check(bob.photo > 400, `The winning kill ends the match, and the loser still sees the photo of it (${JSON.stringify(bob)})`);
  await A.getByTestId('scoreboard').waitFor({ timeout: 8000 });
  const seen = await A.evaluate(() => window.__seen);
  const stayed = seen.board - seen.kill;
  check(stayed > 700 && stayed < 2500, `The match stays on screen a moment longer, to film what happens next (${Math.round(stayed)} ms)`);
  await A.getByTestId('clip').waitFor({ timeout: 5000 });
  await A.screenshot({ path: join(out, 'clip-making.png') });
  await ready(A);
  const auto = await playing(A, '.clip-card > .clip-screen video');
  check(auto?.muted && auto.w === 720 && auto.h === 1280, `The winner's clip plays by itself, without sound (${auto?.w}x${auto?.h})`);
  const words = (await A.getByTestId('clip').innerText()).replace(/\s+/g, ' ');
  check(/Final kill/i.test(words) && /Bartholomew Wong Blip, \d+ m/.test(words), `It's titled as the final kill ("${words}")`);
  check((await B.getByTestId('clip').count()) === 0, 'The loser, with no kills, gets no clip');
  const parts = (page) => ({ 'the clip': page.locator('.clip-card > .clip-screen'), Share: page.locator('.clip-card').getByRole('button', { name: 'Share' }), 'Play again': page.getByRole('button', { name: 'Play again' }), Stats: page.getByRole('button', { name: 'Stats' }) });
  const bad = await misfits(A, 'scoreboard-clip', parts(A));
  check(bad.length === 0, bad.length ? `The scoreboard with a clip doesn't fit:\n         ${bad.join('\n         ')}` : 'The clip, Share, Stats and Play again fit every screen');

  say('The saved video');
  await A.locator('.clip-card').getByRole('button', { name: 'Share' }).click();
  const shared = await A.evaluate(() => { const f = window.__shared?.files?.[0]; return f && { type: f.type, name: f.name, size: f.size }; });
  check(shared?.type === 'video/mp4' && shared.size > 100_000 && shared.size < 8_000_000, `Share hands the phone an MP4 (${shared?.name}, ${Math.round((shared?.size ?? 0) / 1024)} KB)`);
  await A.locator('.clip-card > .clip-screen').click();
  const loud = await playing(A, 'dialog video');
  check(loud && !loud.muted, 'Tapping it opens it big, with sound');
  await A.waitForTimeout(400);
  await A.screenshot({ path: join(out, 'clip-open.png') });
  // Where there's no share sheet (a laptop), it's a download.
  await A.getByRole('button', { name: 'Close' }).click();
  await A.evaluate(() => { navigator.canShare = undefined; });
  await A.locator('.clip-card > .clip-screen').click();
  const [download] = await Promise.all([A.waitForEvent('download', { timeout: 8000 }), A.locator('dialog').getByRole('link', { name: 'Save' }).click()]);
  const file = join(out, 'final-kill.mp4');
  await download.saveAs(file);
  await A.getByRole('button', { name: 'Close' }).click();
  const v = probe(file);
  check(v.count === 2 && v.video?.codec_name === 'h264' && /Baseline/.test(v.video.profile) && v.video.width === 720 && v.video.height === 1280, `Save downloads H.264 ${v.video?.profile} at ${v.video?.width}x${v.video?.height}`);
  check(v.audio?.codec_name === 'aac' && v.seconds > 5.5 && v.seconds < 9, `with AAC sound, ${v.seconds.toFixed(1)} s long`);
  const level = loudness(file);
  check(level.mean > -40 && level.max > -12 && level.max < 0, `The sound is there and doesn't clip (average ${level.mean} dB, peak ${level.max} dB)`);
  const frames = Number(v.video?.nb_frames);
  check(Math.abs(frames - Number(v.video?.duration) * 30) <= 1, `Every picture is there: ${frames} at 30 a second`);
  const run = 0.8, frozen = v.seconds - 1.4, card = v.seconds - 0.4;
  check(share(file, run, PERSON) > 0.03 && share(file, run, YELLOW, [0.05, 0.2]) > 0.1, 'It starts with Bob in view under a FINAL KILL banner');
  check(share(file, frozen, RED, [0.5, 0.75]) > 0.12 && share(file, frozen, PERSON, [0.1, 0.45]) > 0.05, 'It freezes on him with the ELIMINATED stamp below his face');
  check(share(file, card, NIGHT) > 0.5 && share(file, card, LIME, [0.35, 0.6]) > 0.1 && share(file, card, PERSON) === 0, "It ends on the game's name");
  check(share(file, frozen, PERSON, [0, 0.5]) > share(file, run, PERSON, [0, 0.5]), 'The camera has moved in on him by then');

  // More than 5 s after the end by now.
  check((await photosLeft(code)) === null, 'The photo of the kill is gone from the database');

  say('A second round, won with a grenade');
  await A.getByRole('button', { name: 'Play again' }).click();
  await B.getByText('Lobby').waitFor({ timeout: 8000 });
  await startMatch.again(A, B);
  await A.waitForFunction(() => window.__ltRecorder?.ring.length > 45, null, { timeout: 15000 });
  for (const hp of [75, 50]) {
    await A.getByTestId('fire').dispatchEvent('pointerdown');
    await B.locator('.hp').filter({ hasText: String(hp) }).waitFor({ timeout: 6000 });
    await A.waitForTimeout(450);
  }
  await A.getByTestId('grenade').dispatchEvent('pointerdown');
  await A.getByTestId('scoreboard').waitFor({ timeout: 10000 });
  await ready(A);
  const second = (await A.getByTestId('clip').innerText()).replace(/\s+/g, ' ');
  check(/Final kill/i.test(second) && /Grenade, \d+ m/.test(second) && /Clips \(2\)/i.test(second), `The grenade kill gets its own clip, and the first is still there ("${second}")`);
  await A.getByRole('button', { name: /Clips/ }).click();
  await A.locator('.clip-row button').nth(1).click();
  const old = await playing(A, 'dialog video');
  check(!!old, 'The clip from the first round still plays');
  const sheet = (page) => ({ 'the clip*': page.locator('dialog .clip-screen'), Save: page.locator('dialog').getByRole('link', { name: 'Save' }), Close: page.getByRole('button', { name: 'Close' }), 'the other clip': page.locator('.clip-row button').first() });
  const tight = await misfits(A, 'clips', sheet(A));
  check(tight.length === 0, tight.length ? `Your clips doesn't fit:\n         ${tight.join('\n         ')}` : 'Your clips fits every screen, with Save and the other clips');
  await A.locator('.clip-row button').first().click();
  const [again] = await Promise.all([A.waitForEvent('download', { timeout: 8000 }), A.locator('dialog').getByRole('link', { name: 'Save' }).click()]);
  await again.saveAs(join(out, 'grenade-kill.mp4'));
  const nade = probe(join(out, 'grenade-kill.mp4'));
  check(nade.count === 2 && nade.seconds > 7 && nade.seconds < 9, `The grenade clip is ${nade.seconds.toFixed(1)} s with sound`);
  return code;
}
