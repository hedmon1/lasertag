// Posting a clip. The video comes with two proofs: a Google account, and the game's own id, which
// has to be the one that made the kill. Nothing else can be posted, and each kill only once.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import { logger } from 'firebase-functions';
import { LIMITS, type ClipCard, type PostReply, type PostRequest } from '../../src/clips/api.ts';
import { CAPTION_MAX } from '../../src/game/captions.ts';
import { spend } from './limits.ts';
import { look } from './look.ts';
import { isGoogle, mustBeOpen, personFor } from './people.ts';
import { Refused } from './refused.ts';
import { at, deleteFiles, holdBack, isId, publish, read, saveFiles, type PrivateClip } from './store.ts';
import { checkClip, remake } from './video.ts';
import { checkWords } from './words.ts';

/** A post that has been going for longer than this has died, and can be tried again. */
const DEAD_MS = 5 * 60_000;

export interface Post {
  /** The Google account's token, and the game's. */
  account: string | undefined;
  game: string | undefined;
  request: unknown;
  video: Uint8Array | undefined;
}

const verified = async (token: string | undefined): Promise<DecodedIdToken | undefined> => (token ? getAuth().verifyIdToken(token).catch(() => undefined) : undefined);

function readRequest(x: unknown): PostRequest {
  const r = x as Partial<PostRequest> | null;
  if (!r || typeof r.code !== 'string' || !/^[A-HJ-NP-Z]{4}$/.test(r.code) || !isId(r.shot) || !Array.isArray(r.names) || r.names.length !== 2) {
    throw new Refused('invalid-argument', 'This clip came without its match. Try posting it again.');
  }
  return r as PostRequest;
}

/** Takes the kill for this post. Returns the post it already has, if it went through before. */
async function claim(id: string, mine: PrivateClip): Promise<PostReply | null> {
  let was: PrivateClip | null = null;
  const { committed } = await at(`private/${id}`).transaction((p: PrivateClip | null) => {
    was = p;
    return p === null || (p.state === 'checking' && mine.at - p.at > DEAD_MS) ? mine : undefined;
  });
  if (committed) return null;
  const { state, author } = was as unknown as PrivateClip;
  // The answer got lost on the way, and the phone asks again.
  if (author === mine.author && (state === 'live' || state === 'waiting')) return { id, state };
  if (state === 'removed') throw new Refused('already-exists', "This clip was removed, so it can't be posted again.");
  if (state === 'refused') throw new Refused('already-exists', "This clip can't be posted.");
  throw new Refused('already-exists', state === 'checking' ? 'This clip is being posted already.' : 'This clip was posted already.');
}

export async function post(p: Post): Promise<PostReply> {
  const [account, player] = await Promise.all([verified(p.account), verified(p.game)]);
  await mustBeOpen(account?.uid);
  const person = await personFor(account?.uid, isGoogle(account));
  const { code, shot: id, ...said } = readRequest(p.request);

  const kill = (await getDatabase().ref(`games/${code}/kills/${id}`).get()).val() as { by: string; target: string; at: number } | null;
  if (!kill || !player || kill.by !== player.uid) throw new Refused('permission-denied', 'Only the phone that got the kill can post it.');
  if (Date.now() - kill.at > LIMITS.killAgeMs) throw new Refused('failed-precondition', 'Only a kill from the last day can be posted.');
  if (await read<boolean>(`optOut/${kill.target}`)) throw new Refused('permission-denied', "The other player doesn't let others post clips of them.");

  const caption = checkWords(said.caption, CAPTION_MAX, 'caption');
  for (const name of said.names) checkWords(name, 16, "player's name");
  if (!p.video?.length) throw new Refused('invalid-argument', 'The video is missing. Try posting it again.');
  await checkClip(p.video);

  const mine: PrivateClip = { state: 'checking', at: Date.now(), author: person.uid, shooter: kill.by, target: kill.target };
  const before = await claim(id, mine);
  if (before) return before;
  let giveBack = async () => {};
  let file: string | undefined;
  const dir = await mkdtemp(join(tmpdir(), 'clip-'));
  try {
    giveBack = await spend(person.uid, 'posts', LIMITS.postsADay, `You can post ${LIMITS.postsADay} clips a day. Try again tomorrow.`);
    const input = join(dir, 'sent.mp4');
    await writeFile(input, p.video);
    const made = await remake(dir, input);
    const verdict = await look(made.looks);
    if (verdict === 'bad') {
      // Not kept anywhere. Only the kill is marked, so it isn't sent again and again.
      await at('').update({ [`private/${id}/state`]: 'refused', [`people/${person.uid}/posts/${id}`]: 'refused' });
      logger.warn('A clip was refused by the picture check', { id, account: person.uid });
      throw new Refused('invalid-argument', "This clip can't be posted. The picture check found something that isn't allowed.");
    }
    file = await saveFiles(made);
    const card: ClipCard = { by: person.uid, name: person.name, caption, at: mine.at, secs: made.secs, votes: 0, comments: 0, rank: 0, day: 0, file };
    if (verdict === 'clear') await publish(id, mine, card);
    else await holdBack(id, mine, card);
    logger.info('Posted', { id, verdict, sent: p.video.length, kept: made.mp4.length });
    return { id, state: verdict === 'clear' ? 'live' : 'waiting' };
  } catch (e) {
    // It can be tried again, unless it was refused for good.
    if ((await read(`private/${id}/state`)) === 'checking') {
      await at(`private/${id}`).remove();
      await giveBack();
      await deleteFiles(file).catch(() => {});
    }
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
