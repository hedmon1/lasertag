// Everything on the clips page except posting. Run with `npm run test:clips`.
import { beforeEach, describe, expect, it } from 'vitest';
import { LIMITS, RULES_VERSION, dayRankOf, rankOf, weekOf } from '../../src/clips/api.ts';
import { BUCKET, FUNCTIONS, STORAGE, call, clipUp, google, member, open, owner, phone, putFile, read, reset, write } from './harness.ts';

beforeEach(reset);


describe('joining', () => {
  it('needs a Google account, a good nickname, an age and the rules', async () => {
    const who = await google(), ask = { do: 'join', name: ' Annie ', over13: true, rules: RULES_VERSION };
    expect(await call(null, ask)).toMatchObject({ ok: false, need: 'signin' });
    expect(await call(await phone(), ask)).toMatchObject({ ok: false, need: 'signin' });
    expect((await call(who, { ...ask, over13: false })).message).toBe('You have to be 13 or older.');
    expect((await call(who, { ...ask, rules: 0 })).message).toContain('Accept the rules first');
    expect((await call(who, { ...ask, name: 'Admin' })).message).toContain("can't be used");
    expect(await read('clips/people')).toBeNull();
    expect(await call(who, ask)).toMatchObject({ ok: true, body: { name: 'Annie' } });
    const { joinedAt } = await read(`clips/people/${who.uid}`);
    // Joining again only changes the nickname.
    await call(who, { ...ask, name: 'Ann B' });
    expect(await read(`clips/people/${who.uid}`)).toEqual({ name: 'Ann B', rules: RULES_VERSION, joinedAt });
  });
});

describe('upvotes', () => {
  it('counts one per account, however often it is pressed, and can be taken back', async () => {
    const ann = await member('Annie'), bob = await member('Bobby'), { id, card } = await clipUp(ann);
    await Promise.all(Array.from({ length: 5 }, () => call(bob, { do: 'vote', id, up: true })));
    await call(ann, { do: 'vote', id, up: true });
    expect(await read(`clips/public/${id}`)).toMatchObject({ votes: 2, rank: rankOf(card.at, 2), day: dayRankOf(card.at, 2) });
    expect(await read(`clips/votes/${bob.uid}/${id}`)).toBe(true);
    await call(bob, { do: 'vote', id, up: false });
    await call(bob, { do: 'vote', id, up: false });
    expect(await read(`clips/public/${id}`)).toMatchObject({ votes: 1, rank: rankOf(card.at, 1), day: dayRankOf(card.at, 1) });
    expect(await read(`clips/votes/${bob.uid}`)).toBeNull();
  });

  it('needs an account, and a clip that is there', async () => {
    const ann = await member('Annie'), { id } = await clipUp(ann);
    expect(await call(null, { do: 'vote', id, up: true })).toMatchObject({ need: 'signin' });
    expect(await call(await google(), { do: 'vote', id, up: true })).toMatchObject({ need: 'join' });
    expect((await call(ann, { do: 'vote', id: '-NotThere0001', up: true })).message).toBe("This clip isn't here any more.");
    expect((await call(ann, { do: 'vote', id: '../../open', up: true })).ok).toBe(false);
    expect(await read('clips/public/-NotThere0001')).toBeNull();
  });

  it("puts this week's clips first, and the most upvoted first in a week", () => {
    const monday = Date.UTC(2026, 11, 21), sunday = monday - 1;
    expect(weekOf(monday)).toBe(weekOf(sunday) + 1);
    expect(weekOf(monday + 7 * 24 * 3600_000 - 1)).toBe(weekOf(monday));
    expect(rankOf(monday, 0)).toBeGreaterThan(rankOf(sunday, 999_999));
    expect(rankOf(monday, 3)).toBeGreaterThan(rankOf(monday + 1000, 2));
  });
});

describe('comments', () => {
  it('shows a comment, counts it, and waits ten seconds before the next', async () => {
    const ann = await member('Annie'), { id } = await clipUp(ann);
    const r = await call(ann, { do: 'comment', id, text: '  so   close ' });
    expect(await read(`clips/comments/${id}/${r.body.id}`)).toMatchObject({ by: ann.uid, name: 'Annie', text: 'so close' });
    expect((await read(`clips/public/${id}`)).comments).toBe(1);
    expect((await call(ann, { do: 'comment', id, text: 'again' })).message).toBe('Wait 10 seconds between comments.');
    await write(`clips/people/${ann.uid}/lastCommentAt`, Date.now() - LIMITS.commentEveryMs);
    expect((await call(ann, { do: 'comment', id, text: 'again' })).ok).toBe(true);
    expect((await read(`clips/public/${id}`)).comments).toBe(2);
  });

  it('refuses empty ones, bad words, links, and clips that are gone', async () => {
    const ann = await member('Annie'), { id } = await clipUp(ann);
    expect((await call(ann, { do: 'comment', id, text: '  ' })).message).toBe('Write something first.');
    expect((await call(ann, { do: 'comment', id, text: 'kill yourself' })).message).toContain('That comment has a word');
    expect((await call(ann, { do: 'comment', id, text: 'www.x.com' })).message).toContain("aren't allowed in a comment");
    expect((await call(ann, { do: 'comment', id: '-NotThere0001', text: 'hi' })).ok).toBe(false);
    expect((await call(await phone(), { do: 'comment', id, text: 'hi' })).need).toBe('signin');
    expect(await read('clips/comments')).toBeNull();
  });
});

describe('reports', () => {
  it('hides a clip at once when someone says they are in it, and its old link stops working', async () => {
    const ann = await member('Annie'), { id, card } = await clipUp(ann), before = `clips/${card.file}.mp4`;
    expect((await open(before)).status).toBe(200);
    // No account needed: the one every phone has will do.
    expect((await call(await phone(), { do: 'report', id, why: 'me' })).ok).toBe(true);
    expect(await read(`clips/public/${id}`)).toBeNull();
    expect((await open(before)).status).toBe(404);
    const item = await read(`clips/review/${id}`);
    expect(item).toMatchObject({ kind: 'clip', why: 'me', live: false });
    expect(item.file).not.toBe(card.file);
    expect((await open(`clips/${item.file}.mp4`)).status).toBe(200);
    expect(await read(`clips/people/${ann.uid}/posts/${id}`)).toBe('hidden');
  });

  it('hides it after three reports by different people', async () => {
    const ann = await member('Annie'), { id } = await clipUp(ann), a = await phone();
    for (let i = 0; i < 4; i++) await call(a, { do: 'report', id, why: 'hate' });
    await call(await phone(), { do: 'report', id, why: 'other' });
    expect(await read(`clips/public/${id}`)).not.toBeNull();
    await call(await phone(), { do: 'report', id, why: 'bullying' });
    expect(await read(`clips/public/${id}`)).toBeNull();
    expect(await read(`clips/review/${id}`)).toMatchObject({ why: 'reports' });
  });

  it('comes back when the owner approves it, and then stays up but is still listed', async () => {
    const ann = await member('Annie'), boss = await owner(), { id } = await clipUp(ann, { votes: 4, comments: 2 });
    await call(await phone(), { do: 'report', id, why: 'me' });
    await call(boss, { do: 'review', key: id, verdict: 'approve' });
    const back = await read(`clips/public/${id}`);
    expect(back).toMatchObject({ votes: 4, comments: 2 });
    expect((await open(`clips/${back.file}.mp4`)).status).toBe(200);
    expect(await read('clips/review')).toBeNull();
    expect(await read(`clips/people/${ann.uid}/posts/${id}`)).toBe('live');
    // One person can't keep taking a fine clip down.
    await call(await phone(), { do: 'report', id, why: 'me' });
    expect(await read(`clips/public/${id}`)).not.toBeNull();
    expect(await read(`clips/review/${id}`)).toMatchObject({ why: 'me', live: true });
  });

  it('hides a comment after three reports, and the owner can bring it back', async () => {
    const ann = await member('Annie'), boss = await owner(), { id } = await clipUp(ann);
    const cid = (await call(ann, { do: 'comment', id, text: 'too slow' })).body.id;
    for (let i = 0; i < 3; i++) await call(await phone(), { do: 'report', id, comment: cid, why: 'bullying' });
    expect(await read(`clips/comments/${id}`)).toBeNull();
    expect((await read(`clips/public/${id}`)).comments).toBe(0);
    expect(await read(`clips/review/${cid}`)).toMatchObject({ kind: 'comment', clip: id, text: 'too slow', name: 'Annie' });
    await call(boss, { do: 'review', key: cid, verdict: 'approve' });
    expect(await read(`clips/comments/${id}/${cid}`)).toMatchObject({ text: 'too slow' });
    expect((await read(`clips/public/${id}`)).comments).toBe(1);
  });

  it('has a limit a day for a person and for an address, which is never kept as it is', async () => {
    const ann = await member('Annie'), { id } = await clipUp(ann), who = await phone();
    for (let i = 0; i < LIMITS.reportsADay; i++) expect((await call(who, { do: 'report', id, why: 'other' }, `9.9.9.${i}, 5.6.7.8`)).ok).toBe(true);
    expect((await call(who, { do: 'report', id, why: 'other' })).message).toContain('You reported a lot today');
    const today = Object.values(await read('clips/limits'))[0] as Record<string, unknown>;
    // The made-up addresses in front didn't count: one real address, one person.
    expect(Object.keys(today).filter((k) => k.startsWith('ip-'))).toHaveLength(1);
    expect(JSON.stringify(today)).not.toContain('5.6.7.8');
    expect((await call(await phone(), { do: 'report', id, why: 'nonsense' })).ok).toBe(false);
    expect((await call(null, { do: 'report', id, why: 'me' })).ok).toBe(false);
  });
});

describe('removing', () => {
  it("lets the player in it, the one who posted it and the owner delete a clip, and nobody else", async () => {
    const ann = await member('Annie'), boss = await owner(), zed = await member('Zed');
    for (const who of ['target', 'author', 'owner'] as const) {
      const c = await clipUp(ann), cid = (await call(zed, { do: 'comment', id: c.id, text: 'ha' })).body.id;
      await write(`clips/people/${zed.uid}/lastCommentAt`, 0);
      for (const other of [zed, c.shooter, await phone(), null]) expect((await call(other, { do: 'remove', id: c.id })).message).toBe("You can't remove this.");
      expect((await call({ target: c.target, author: ann, owner: boss }[who], { do: 'remove', id: c.id })).ok, who).toBe(true);
      expect(await read(`clips/public/${c.id}`)).toBeNull();
      expect(await read(`clips/comments/${c.id}`)).toBeNull();
      expect(await read(`clips/people/${zed.uid}/said/${c.id}/${cid}`)).toBeNull();
      expect(await read(`clips/starring/${c.target.uid}`)).toBeNull();
      expect(await read(`clips/private/${c.id}/state`)).toBe('removed');
      expect((await open(`clips/${c.card.file}.mp4`)).status).toBe(404);
      expect((await open(`clips/${c.card.file}.jpg`)).status).toBe(404);
    }
  });

  it('lets the player in it delete a clip that is hidden, and with the page closed', async () => {
    const ann = await member('Annie'), c = await clipUp(ann);
    await call(c.target, { do: 'report', id: c.id, why: 'me' });
    const { file } = await read(`clips/review/${c.id}`);
    await write('clips/open', false);
    expect((await call(c.target, { do: 'remove', id: c.id })).ok).toBe(true);
    expect(await read('clips/review')).toBeNull();
    expect((await open(`clips/${file}.mp4`)).status).toBe(404);
  });

  it('lets a comment be deleted by who wrote it and by who posted the clip', async () => {
    const ann = await member('Annie'), zed = await member('Zed'), other = await member('Other'), { id } = await clipUp(ann);
    for (const who of [zed, ann]) {
      await write(`clips/people/${zed.uid}/lastCommentAt`, 0);
      const cid = (await call(zed, { do: 'comment', id, text: 'hm' })).body.id;
      expect((await call(other, { do: 'remove', id, comment: cid })).message).toBe("You can't remove this.");
      expect((await call(who, { do: 'remove', id, comment: cid })).ok).toBe(true);
      expect(await read(`clips/comments/${id}`)).toBeNull();
      expect((await read(`clips/public/${id}`)).comments).toBe(0);
    }
  });

  it('deletes an account with its clips, comments and upvotes', async () => {
    const ann = await member('Annie'), zed = await member('Zed'), mine = await clipUp(ann), theirs = await clipUp(zed);
    await call(ann, { do: 'comment', id: theirs.id, text: 'hi' });
    await call(ann, { do: 'vote', id: theirs.id, up: true });
    expect((await call(ann, { do: 'leave' })).ok).toBe(true);
    expect(await read(`clips/public/${mine.id}`)).toBeNull();
    expect(await read(`clips/public/${theirs.id}`)).toMatchObject({ votes: 0, comments: 0 });
    expect(await read(`clips/comments/${theirs.id}`)).toBeNull();
    expect(await read(`clips/people/${ann.uid}`)).toBeNull();
    expect(await read(`clips/votes/${ann.uid}`)).toBeNull();
  });
});

describe('the owner', () => {
  it('bans someone: everything of theirs goes, and they stay out', async () => {
    const boss = await owner(), zed = await member('Zed'), ann = await member('Annie'), theirs = await clipUp(zed), fine = await clipUp(ann);
    await call(zed, { do: 'comment', id: fine.id, text: 'hi' });
    expect((await call(boss, { do: 'ban', uid: zed.uid })).ok).toBe(true);
    expect(await read(`clips/public/${theirs.id}`)).toBeNull();
    expect(await read(`clips/comments/${fine.id}`)).toBeNull();
    expect((await call(zed, { do: 'vote', id: fine.id, up: true })).message).toContain('any more');
    expect((await call(zed, { do: 'join', name: 'Newname', over13: true, rules: RULES_VERSION })).message).toContain('any more');
    // Deleting the account doesn't lift it.
    await call(zed, { do: 'leave' });
    expect(await read(`clips/people/${zed.uid}`)).toEqual({ banned: true });
    expect((await call(boss, { do: 'ban', uid: boss.uid })).ok).toBe(false);
  });

  it('has an off switch', async () => {
    const boss = await owner(), ann = await member('Annie'), { id } = await clipUp(ann);
    await call(boss, { do: 'open', open: false });
    expect((await call(ann, { do: 'vote', id, up: true })).message).toBe('Clips are closed right now. Try again later.');
    expect((await call(boss, { do: 'vote', id, up: true })).ok).toBe(true);
    await call(boss, { do: 'open', open: true });
    expect((await call(ann, { do: 'vote', id, up: true })).ok).toBe(true);
  });

  it('is the only one who can do these', async () => {
    const ann = await member('Annie'), { id } = await clipUp(ann);
    for (const who of [ann, await phone(), null]) {
      for (const ask of [{ do: 'review', key: id, verdict: 'delete' }, { do: 'ban', uid: ann.uid }, { do: 'open', open: false }]) expect((await call(who, ask)).message).toBe('Only the owner can do this.');
    }
    expect(await read('clips/open')).toBe(true);
    for (const junk of [null, {}, { do: 'nonsense' }, 'x', { do: 'vote', id: { a: 1 } }]) expect((await call(ann, junk as object)).ok).toBe(false);
  });
});

describe('files', () => {
  it('can be opened with their link, and never uploaded, changed, deleted or listed', async () => {
    const who = await google(), path = 'clips/abc.mp4';
    await putFile(path);
    expect((await open(path)).status).toBe(200);
    const at = `${STORAGE}/v0/b/${BUCKET}/o`, headers = { authorization: `Firebase ${who.token}`, 'content-type': 'video/mp4' };
    for (const name of ['clips/new.mp4', path, 'other/x.mp4']) expect((await fetch(`${at}?name=${encodeURIComponent(name)}`, { method: 'POST', headers, body: 'x' })).status, name).toBe(403);
    expect((await fetch(`${at}/${encodeURIComponent(path)}`, { method: 'DELETE', headers })).status).toBe(403);
    expect((await fetch(`${at}?prefix=clips/`, { headers })).status).toBe(403);
    await putFile('secret/x.txt');
    expect((await open('secret/x.txt', headers)).status).toBe(403);
  });
});


describe('a clip link', () => {
  const page = async (id: string) => (await fetch(`${FUNCTIONS}/clipPage/c/${id}`)).text();
  const meta = (html: string, name: string) => new RegExp(`property="${name}" content="([^"]*)"`).exec(html)?.[1];

  it('has the picture and the caption for chats, and sends people on to the clip', async () => {
    const { id, card } = await clipUp(await member('Annie'), { caption: `"Got" <b>you</b> & 'him'` });
    const html = await page(id);
    expect(meta(html, 'og:title')).toBe('&#34;Got&#34; &#60;b&#62;you&#60;/b&#62; &#38; &#39;him&#39;');
    expect(meta(html, 'og:image')).toContain(encodeURIComponent(`clips/${card.file}-wide.jpg`));
    expect(meta(html, 'og:video')).toContain(encodeURIComponent(`clips/${card.file}.mp4`));
    expect(meta(html, 'og:description')).toContain('Posted by Ann.');
    expect(html).toContain(`location.replace("/#/clips/${id}")`);
    expect(html).not.toContain('<b>');
  });

  it("shows the game's own picture for one that's gone, made up, or while the page is closed", async () => {
    const { id } = await clipUp(await member('Annie'));
    for (const x of ['-NotThere0001', '%22%3E%3Cscript%3E', '']) {
      const html = await page(x);
      expect(meta(html, 'og:image')).toMatch(/\/preview\.png$/);
      expect(html.match(/<script>/g)).toHaveLength(1);
    }
    await write('clips/open', false);
    expect(meta(await page(id), 'og:image')).toMatch(/\/preview\.png$/);
  });
});
