// Where clips are kept, and every way one can move: up on the page, hidden, back again, gone.
// Phones can't write any of this. database.rules.json only lets them read their part.
import { randomBytes } from 'node:crypto';
import { getDatabase, type Reference } from 'firebase-admin/database';
import { getStorage } from 'firebase-admin/storage';
import { logger } from 'firebase-functions';
import { dayRankOf, rankOf, type ClipCard, type ClipComment, type ClipState, type ReportReason, type ReviewItem } from '../../src/clips/api.ts';
import type { MadeClip } from './video.ts';

/** What only the server sees of a clip: clips/private/{id}. It stays after the clip is gone, so the same kill can't be posted again. */
export interface PrivateClip {
  state: ClipState;
  at: number;
  /** The account that posted it. */
  author: string;
  /** The two players, by their ids in the game. */
  shooter: string;
  target: string;
  /** The owner has looked at it, so reports don't hide it any more. */
  approved?: boolean;
  /** The clip while it isn't on the page. */
  card?: ClipCard;
  reports?: Record<string, ReportReason>;
  comments?: Record<string, PrivateComment>;
}

export interface PrivateComment {
  approved?: boolean;
  /** The comment while it's hidden. */
  card?: ClipComment;
  reports?: Record<string, ReportReason>;
}

export const at = (path: string): Reference => getDatabase().ref(`clips/${path}`);
export const read = async <T>(path: string): Promise<T | null> => (await at(path).get()).val() as T | null;
const write = (changes: Record<string, unknown>) => at('').update(changes);

/** Ids are the database's own (push). Checked, because they become part of a path. */
export const isId = (x: unknown): x is string => typeof x === 'string' && /^[-\w]{8,40}$/.test(x);

// ---------- files ----------

const KINDS = ['.mp4', '.jpg', '-wide.jpg'] as const;
/** Nobody can guess it, so a hidden clip can't be opened by someone who never had the link. */
const newFile = () => randomBytes(16).toString('hex');
const file = (name: string, kind: string) => getStorage().bucket().file(`clips/${name}${kind}`);

export async function saveFiles(made: MadeClip): Promise<string> {
  const name = newFile();
  const parts = { '.mp4': made.mp4, '.jpg': made.jpg, '-wide.jpg': made.wide };
  await Promise.all(KINDS.map((kind) => file(name, kind).save(parts[kind], {
    resumable: false,
    // Kept by the phone that watched it, and by nobody in between.
    metadata: { contentType: kind === '.mp4' ? 'video/mp4' : 'image/jpeg', cacheControl: 'private, max-age=3600' },
  })));
  return name;
}

/** Gives a clip's files a new name, so every link to the old one stops working. */
async function moveFiles(from: string): Promise<string> {
  const to = newFile();
  await Promise.all(KINDS.map((kind) => file(from, kind).move(file(to, kind))));
  return to;
}

export async function deleteFiles(name: string | undefined) {
  if (name) await Promise.all(KINDS.map((kind) => file(name, kind).delete({ ignoreNotFound: true })));
}

// ---------- clips ----------

/** Puts a clip on the page for the first time, and tells the player who's in it. */
export async function publish(id: string, p: PrivateClip, card: ClipCard) {
  const now = Date.now();
  await write({
    [`public/${id}`]: { ...card, at: now, rank: rankOf(now, card.votes), day: dayRankOf(now, card.votes) },
    [`private/${id}/state`]: 'live',
    [`private/${id}/card`]: null,
    [`people/${p.author}/posts/${id}`]: 'live',
    [`starring/${p.target}/${id}`]: { name: card.name, at: now },
    [`review/${id}`]: null,
  });
}

/** Keeps a new clip off the page until the owner has looked at it. */
export async function holdBack(id: string, p: PrivateClip, card: ClipCard) {
  await write({
    [`private/${id}/state`]: 'waiting',
    [`private/${id}/card`]: card,
    [`people/${p.author}/posts/${id}`]: 'waiting',
    [`review/${id}`]: reviewOf(id, card, 'unsure', false),
  });
}

function reviewOf(id: string, card: ClipCard, why: ReviewItem['why'], live: boolean): ReviewItem {
  return { kind: 'clip', clip: id, why, live, at: Date.now(), by: card.by, name: card.name, text: card.caption, file: card.file };
}

/** Moves a clip from one state to the next. False if something else got there first. */
async function change(id: string, from: ClipState[], to: ClipState): Promise<boolean> {
  const { committed, snapshot } = await at(`private/${id}/state`).transaction((s: ClipState | null) => (s === null ? null : from.includes(s) ? to : undefined));
  return committed && snapshot.val() === to;
}

/** Takes a reported clip off the page until the owner has looked at it. One they approved before stays up. */
export async function reported(id: string, why: 'me' | 'reports') {
  const p = await read<PrivateClip>(`private/${id}`), card = await read<ClipCard>(`public/${id}`);
  if (!p || !card) return;
  if (p.approved) return void (await at(`review/${id}`).set(reviewOf(id, card, why, true)));
  if (!(await change(id, ['live'], 'hidden'))) return;
  // Off the page first. The files get their new name after that.
  await write({ [`public/${id}`]: null, [`private/${id}/card`]: card, [`people/${p.author}/posts/${id}`]: 'hidden', [`review/${id}`]: reviewOf(id, card, why, false) });
  try {
    const moved = await moveFiles(card.file);
    // Deleted meanwhile: then the files under their new name go too.
    if ((await read<ClipState>(`private/${id}/state`)) !== 'hidden') return void (await deleteFiles(moved));
    await write({ [`private/${id}/card/file`]: moved, [`review/${id}/file`]: moved });
  } catch (e) {
    logger.error('A hidden clip kept its old link', { id, error: String(e) });
  }
}

/** The owner says it's fine. */
export async function approve(id: string) {
  const p = await read<PrivateClip>(`private/${id}`);
  if (!p) return;
  await write({ [`private/${id}/approved`]: true, [`review/${id}`]: null });
  if (p.state === 'waiting' && p.card) return publish(id, p, p.card);
  if (p.card && (await change(id, ['hidden'], 'live'))) await write({ [`public/${id}`]: p.card, [`private/${id}/card`]: null, [`people/${p.author}/posts/${id}`]: 'live' });
}

/** Deletes a clip for good, with its comments and files. */
export async function takeDown(id: string, why: 'removed' | 'refused' = 'removed') {
  const p = await read<PrivateClip>(`private/${id}`);
  if (!p) return;
  const card = p.card ?? (await read<ClipCard>(`public/${id}`));
  const comments = { ...(await read<Record<string, ClipComment>>(`comments/${id}`)) };
  for (const [cid, c] of Object.entries(p.comments ?? {})) if (c.card) comments[cid] = c.card;
  await write({
    [`public/${id}`]: null,
    [`comments/${id}`]: null,
    [`review/${id}`]: null,
    [`starring/${p.target}/${id}`]: null,
    [`people/${p.author}/posts/${id}`]: why,
    [`private/${id}`]: { state: why, at: p.at, author: p.author, shooter: p.shooter, target: p.target },
    ...Object.fromEntries(Object.entries(comments).flatMap(([cid, c]) => [[`people/${c.by}/said/${id}/${cid}`, null], [`review/${cid}`, null]])),
  });
  await deleteFiles(card?.file);
}

/** Adds to a clip's numbers. False if the clip isn't on the page any more. */
export async function count(id: string, add: { votes?: number; comments?: number }): Promise<boolean> {
  const { snapshot } = await at(`public/${id}`).transaction((c: ClipCard | null) => {
    if (c === null) return null;
    const votes = Math.max(0, c.votes + (add.votes ?? 0));
    return { ...c, votes, comments: Math.max(0, c.comments + (add.comments ?? 0)), rank: rankOf(c.at, votes), day: dayRankOf(c.at, votes) };
  });
  return snapshot.exists();
}

// ---------- comments ----------

export async function commentReported(id: string, cid: string) {
  const p = await read<PrivateComment>(`private/${id}/comments/${cid}`), c = await read<ClipComment>(`comments/${id}/${cid}`);
  if (!c) return;
  const item: ReviewItem = { kind: 'comment', clip: id, why: 'reports', live: !!p?.approved, at: Date.now(), by: c.by, name: c.name, text: c.text };
  if (p?.approved) return void (await at(`review/${cid}`).set(item));
  await write({ [`comments/${id}/${cid}`]: null, [`private/${id}/comments/${cid}/card`]: c, [`review/${cid}`]: item });
  await count(id, { comments: -1 });
}

export async function approveComment(id: string, cid: string) {
  const p = await read<PrivateComment>(`private/${id}/comments/${cid}`);
  await write({ [`private/${id}/comments/${cid}/approved`]: true, [`review/${cid}`]: null });
  if (!p?.card) return;
  await write({ [`comments/${id}/${cid}`]: p.card, [`private/${id}/comments/${cid}/card`]: null });
  await count(id, { comments: 1 });
}

/** Up or hidden, a comment and whose it is. */
export async function findComment(id: string, cid: string): Promise<{ comment: ClipComment; up: boolean } | null> {
  const up = await read<ClipComment>(`comments/${id}/${cid}`);
  if (up) return { comment: up, up: true };
  const hidden = await read<ClipComment>(`private/${id}/comments/${cid}/card`);
  return hidden && { comment: hidden, up: false };
}

export async function deleteComment(id: string, cid: string) {
  const found = await findComment(id, cid);
  if (!found) return;
  await write({ [`comments/${id}/${cid}`]: null, [`private/${id}/comments/${cid}`]: null, [`review/${cid}`]: null, [`people/${found.comment.by}/said/${id}/${cid}`]: null });
  if (found.up) await count(id, { comments: -1 });
}

/** Deletes every clip and comment of an account. */
export async function erase(uid: string) {
  const said = (await read<Record<string, Record<string, true>>>(`people/${uid}/said`)) ?? {};
  const posts = (await read<Record<string, ClipState>>(`people/${uid}/posts`)) ?? {};
  for (const [id, state] of Object.entries(posts)) if (state !== 'removed' && state !== 'refused') await takeDown(id);
  for (const [id, list] of Object.entries(said)) for (const cid of Object.keys(list)) await deleteComment(id, cid);
}
