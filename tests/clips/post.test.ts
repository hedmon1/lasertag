// Posting a clip, from the phone's request to what's on the page. Run with `npm run test:clips`.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS, UPLOAD, dayRankOf, rankOf } from '../../src/clips/api.ts';
import { verdictOf, worst } from '../../functions/src/look.ts';
import { LOOKS, lookAt } from '../../functions/src/video.ts';
import { call, clear, clip, dir, ffmpeg, files, google, kill, member, open, owner, phone, read, reset, send, shotId, startVision, stopVision, vision, write } from './harness.ts';

beforeAll(startVision);
afterAll(stopVision);
beforeEach(reset);

const today = () => new Date().toISOString().slice(0, 10);

describe('posting', () => {
  it("puts a real kill's clip on the page, made again smaller, with its pictures", async () => {
    const author = await member('Annie'), k = await kill(), video = clip({ extra: ['-b:v', '6M', '-minrate', '6M', '-bufsize', '6M', '-metadata', 'comment=where I live'] });
    const before = await files();
    const r = await send({ account: author, game: k.ann, ...k, video });
    expect(r).toMatchObject({ ok: true, body: { id: k.shot, state: 'live' } });

    const card = await read(`clips/public/${k.shot}`);
    expect(card).toMatchObject({ by: author.uid, name: 'Annie', caption: 'Got you from 14 m', votes: 0, comments: 0, secs: 8 });
    expect(card.rank).toBe(rankOf(card.at, 0));
    expect(card.day).toBe(dayRankOf(card.at, 0));
    // The page says nothing about who was in it, and nothing about the game.
    expect(Object.keys(card).sort()).toEqual(['at', 'by', 'caption', 'comments', 'day', 'file', 'name', 'rank', 'secs', 'votes']);
    expect(await read(`clips/private/${k.shot}`)).toMatchObject({ state: 'live', author: author.uid, shooter: k.ann.uid, target: k.bob.uid });
    expect(await read(`clips/people/${author.uid}/posts/${k.shot}`)).toBe('live');
    // Bob hears about it.
    expect(await read(`clips/starring/${k.bob.uid}/${k.shot}`)).toMatchObject({ name: 'Annie' });

    expect((await files()).length - before.length).toBe(3);
    const sent = await open(`clips/${card.file}.mp4`);
    expect(sent.headers.get('content-type')).toBe('video/mp4');
    const mp4 = new Uint8Array(await sent.arrayBuffer());
    expect(mp4.length).toBeLessThan(video.length / 2);
    writeFileSync(join(dir, 'got.mp4'), mp4);
    const about = probe(join(dir, 'got.mp4'));
    expect(about).toMatch(/Video: h264 \(Main\).*540x960.*30 fps/);
    expect(about).toMatch(/Audio: aac/);
    expect(Buffer.from(mp4).includes('where I live')).toBe(false);
    // It can start before all of it is there.
    expect(Buffer.from(mp4).indexOf('moov')).toBeLessThan(Buffer.from(mp4).indexOf('mdat'));
    for (const [kind, size] of [['.jpg', '540x960'], ['-wide.jpg', '1200x630']]) {
      const file = join(dir, 'picture.jpg');
      writeFileSync(file, new Uint8Array(await (await open(`clips/${card.file}${kind}`)).arrayBuffer()));
      expect(probe(file)).toContain(size);
    }

    // Four different pictures were looked at.
    expect(vision.asked).toHaveLength(1);
    expect(new Set(vision.asked[0].map((b) => b.toString('base64'))).size).toBe(LOOKS);
  });

  it('refuses anyone who is not signed in with Google, has no nickname yet, or is banned', async () => {
    const k = await kill(), author = await member('Annie');
    expect(await send({ account: null, game: k.ann, ...k })).toMatchObject({ status: 401, need: 'signin' });
    expect(await send({ account: { uid: 'x', token: 'nonsense' }, game: k.ann, ...k })).toMatchObject({ status: 401, need: 'signin' });
    // The game's own account isn't one.
    expect(await send({ account: k.ann, game: k.ann, ...k })).toMatchObject({ status: 401, need: 'signin' });
    expect(await send({ account: await google(), game: k.ann, ...k })).toMatchObject({ need: 'join' });
    await write(`clips/people/${author.uid}/banned`, true);
    expect(await send({ account: author, game: k.ann, ...k })).toMatchObject({ status: 403 });
    expect(await read('clips/public')).toBeNull();
  });

  it('refuses a clip without a kill, or from anyone but the player who made it', async () => {
    const author = await member('Annie'), k = await kill();
    const only = 'Only the phone that got the kill can post it.';
    expect((await send({ account: author, game: k.ann, ...k, shot: shotId() })).message).toBe(only);
    expect((await send({ account: author, game: k.ann, ...k, code: 'WXYZ' })).message).toBe(only);
    expect((await send({ account: author, game: k.bob, ...k })).message).toBe(only);
    expect((await send({ account: author, game: await phone(), ...k })).message).toBe(only);
    expect((await send({ account: author, game: null, ...k })).message).toBe(only);
    for (const bad of [{ code: '../x' }, { shot: 'a/b' }, { names: [] as never }]) expect((await send({ account: author, game: k.ann, ...k, ...bad })).message).toContain('without its match');
    const old = await kill({ at: Date.now() - LIMITS.killAgeMs - 60_000 });
    expect((await send({ account: author, game: old.ann, ...old })).message).toBe('Only a kill from the last day can be posted.');
    expect(await read('clips/public')).toBeNull();
    expect(vision.asked).toHaveLength(0);
  });

  it("refuses a clip of someone who doesn't want to be posted", async () => {
    const author = await member('Annie'), k = await kill();
    await write(`clips/optOut/${k.bob.uid}`, true);
    expect((await send({ account: author, game: k.ann, ...k })).message).toBe("The other player doesn't let others post clips of them.");
  });

  it('refuses bad words and links in the caption, and bad words in the names on the video', async () => {
    const author = await member('Annie'), k = await kill();
    expect((await send({ account: author, game: k.ann, ...k, caption: 'f u c k' })).message).toContain('That caption has a word');
    expect((await send({ account: author, game: k.ann, ...k, caption: 'mysite.com' })).message).toContain("aren't allowed in a caption");
    expect((await send({ account: author, game: k.ann, ...k, names: ['Ann', 'Shithead'] })).message).toContain("That player's name has a word");
    // Nothing was used up: it can be posted with better words.
    expect(await read(`clips/private/${k.shot}`)).toBeNull();
    expect(await send({ account: author, game: k.ann, ...k, caption: '' })).toMatchObject({ ok: true });
  });

  it("refuses files the game didn't make", async () => {
    const author = await member('Annie'), k = await kill();
    const vp9 = ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8'];
    const wrong: [string, Uint8Array][] = [
      ['text', Buffer.from('hello')],
      ['half a file', clip().subarray(0, 40_000)],
      ['sideways', clip({ w: 1280, h: 720 })],
      ['square', clip({ w: 720, h: 720 })],
      ['too small', clip({ w: 360, h: 640 })],
      ['too short', clip({ secs: 2 })],
      ['too long', clip({ secs: 14, extra: ['-b:v', '2M'] })],
      ['another codec', clip({ secs: 4, codec: vp9 })],
      ['another kind of file', clip({ secs: 4, ext: 'mkv' })],
      ['two videos in one', clip({ secs: 4, extra: ['-map', '0:v', '-map', '0:v', '-map', '1:a'] })],
    ];
    for (const [what, video] of wrong) expect((await send({ account: author, game: k.ann, ...k, video })).message, what).toBe('Only clips made by the game can be posted.');
    expect((await send({ account: author, game: k.ann, ...k, video: new Uint8Array(0) })).message).toContain('missing');
    expect((await send({ account: author, game: k.ann, ...k, video: new Uint8Array(UPLOAD.maxBytes + 1) })).message).toContain('too big');
    expect((await send({ account: author, game: k.ann, ...k, method: 'GET' })).ok).toBe(false);
    expect(await read(`clips/private/${k.shot}`)).toBeNull();
    expect(vision.asked).toHaveLength(0);
  });

  it('posts each kill once, and gives the same answer when the phone asks again', async () => {
    const author = await member('Annie'), other = await member('Zed'), k = await kill();
    const both = await Promise.all([send({ account: author, game: k.ann, ...k }), send({ account: author, game: k.ann, ...k })]);
    // Whichever came second either hears it's on its way, or gets the first one's answer.
    expect(both.some((r) => r.ok)).toBe(true);
    for (const r of both) expect(r.ok ? r.body.state : r.message).toBe(r.ok ? 'live' : 'This clip is being posted already.');
    expect(vision.asked).toHaveLength(1);
    const { file } = await read(`clips/public/${k.shot}`);
    expect(await send({ account: author, game: k.ann, ...k })).toMatchObject({ ok: true, body: { id: k.shot, state: 'live' } });
    expect((await read(`clips/public/${k.shot}`)).file).toBe(file);
    expect((await send({ account: other, game: k.ann, ...k })).message).toBe('This clip was posted already.');
    expect(await read(`clips/limits/${today()}/${author.uid}/posts`)).toBe(1);
  });

  it('lets a post that died halfway be tried again', async () => {
    const author = await member('Annie'), k = await kill();
    const stuck = { state: 'checking', author: author.uid, shooter: k.ann.uid, target: k.bob.uid };
    await write(`clips/private/${k.shot}`, { ...stuck, at: Date.now() - 60_000 });
    expect((await send({ account: author, game: k.ann, ...k })).message).toBe('This clip is being posted already.');
    await write(`clips/private/${k.shot}`, { ...stuck, at: Date.now() - 6 * 60_000 });
    expect((await send({ account: author, game: k.ann, ...k })).ok).toBe(true);
  });

  it('allows ten a day', async () => {
    const author = await member('Annie'), k = await kill();
    await write(`clips/limits/${today()}/${author.uid}/posts`, LIMITS.postsADay);
    await write('clips/limits/2020-01-01/someone/posts', 3);
    expect(await send({ account: author, game: k.ann, ...k })).toMatchObject({ status: 429, message: 'You can post 10 clips a day. Try again tomorrow.' });
    expect(await read(`clips/private/${k.shot}`)).toBeNull();
    await write(`clips/limits/${today()}/${author.uid}/posts`, LIMITS.postsADay - 1);
    expect((await send({ account: author, game: k.ann, ...k })).ok).toBe(true);
  });

  it('is closed until the owner opens it, except for the owner', async () => {
    const author = await member('Annie'), boss = await owner(), k = await kill(), k2 = await kill();
    await write('clips/open', null);
    expect(await send({ account: author, game: k.ann, ...k })).toMatchObject({ status: 503, message: 'Clips are closed right now. Try again later.' });
    expect((await send({ account: boss, game: k2.ann, ...k2 })).ok).toBe(true);
  });
});

describe('the picture check', () => {
  it('goes by the worst picture', () => {
    expect(verdictOf(clear)).toBe('clear');
    expect(verdictOf({ adult: 'UNLIKELY', racy: 'POSSIBLE' })).toBe('clear');
    expect(verdictOf({ adult: 'POSSIBLE', racy: 'UNLIKELY' })).toBe('unsure');
    expect(verdictOf({ adult: 'UNLIKELY', racy: 'LIKELY' })).toBe('unsure');
    expect(verdictOf({ adult: 'LIKELY', racy: 'UNLIKELY' })).toBe('bad');
    expect(verdictOf(undefined)).toBe('unsure');
    expect(verdictOf({ adult: 'UNKNOWN', racy: 'UNLIKELY' })).toBe('unsure');
    expect([worst(['clear', 'clear']), worst(['clear', 'unsure']), worst(['unsure', 'bad']), worst([])]).toEqual(['clear', 'unsure', 'bad', 'unsure']);
  });

  it('looks at one picture from each quarter, up to the very last', () => {
    expect(lookAt(240, () => 0)).toEqual([0, 60, 120, 180]);
    expect(lookAt(240, () => 0.9999)).toEqual([59, 119, 179, 239]);
  });

  it('deletes a bad clip and keeps nothing of it, for good', async () => {
    const author = await member('Annie'), k = await kill(), before = await files();
    vision.reply = [clear, clear, { adult: 'VERY_LIKELY', racy: 'VERY_LIKELY' }, clear];
    expect((await send({ account: author, game: k.ann, ...k })).message).toContain("This clip can't be posted. The picture check");
    expect(await read('clips/public')).toBeNull();
    expect(await read('clips/review')).toBeNull();
    expect(await read(`clips/starring/${k.bob.uid}`)).toBeNull();
    expect(await files()).toEqual(before);
    expect(await read(`clips/people/${author.uid}/posts/${k.shot}`)).toBe('refused');
    vision.reply = clear;
    expect((await send({ account: author, game: k.ann, ...k })).message).toBe("This clip can't be posted.");
  });

  it('keeps an unsure one for the owner, who puts it up or deletes it', async () => {
    const author = await member('Annie'), boss = await owner(), k = await kill(), k2 = await kill();
    vision.reply = { adult: 'POSSIBLE', racy: 'LIKELY' };
    for (const x of [k, k2]) expect(await send({ account: author, game: x.ann, ...x })).toMatchObject({ ok: true, body: { state: 'waiting' } });
    expect(await read('clips/public')).toBeNull();
    // Bob isn't told about something nobody can see.
    expect(await read(`clips/starring/${k.bob.uid}`)).toBeNull();
    const item = await read(`clips/review/${k.shot}`);
    expect(item).toMatchObject({ kind: 'clip', why: 'unsure', live: false, by: author.uid, name: 'Annie', text: 'Got you from 14 m' });
    expect((await open(`clips/${item.file}.mp4`)).status).toBe(200);

    expect((await call(boss, { do: 'review', key: k.shot, verdict: 'approve' })).ok).toBe(true);
    expect(await read(`clips/public/${k.shot}`)).toMatchObject({ caption: 'Got you from 14 m' });
    expect(await read(`clips/starring/${k.bob.uid}/${k.shot}`)).toMatchObject({ name: 'Annie' });
    const { file } = await read(`clips/review/${k2.shot}`);
    expect((await call(boss, { do: 'review', key: k2.shot, verdict: 'delete' })).ok).toBe(true);
    expect((await open(`clips/${file}.mp4`)).status).toBe(404);
    expect(await read('clips/review')).toBeNull();
    expect(Object.keys(await read('clips/public'))).toEqual([k.shot]);
  });

  it('never lets one up unchecked: if the check fails, the clip waits', async () => {
    const author = await member('Annie'), k = await kill();
    vision.reply = 500;
    expect(await send({ account: author, game: k.ann, ...k })).toMatchObject({ ok: true, body: { state: 'waiting' } });
    // It asked twice.
    expect(vision.asked).toHaveLength(2);
  });
});

function probe(file: string): string {
  try {
    execFileSync(ffmpeg, ['-hide_banner', '-i', file], { stdio: 'pipe' });
  } catch (e) {
    return String((e as { stderr: Buffer }).stderr);
  }
  return '';
}
