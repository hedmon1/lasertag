// Everything on the clips page except posting: joining, upvotes, comments, reports, removing, and
// what only the owner can do.
import { getAuth } from 'firebase-admin/auth';
import { COMMENT_MAX, LIMITS, NICKNAME, REPORT_REASONS, RULES_VERSION, type ClipsPerson, type ReportReason } from '../../src/clips/api.ts';
import { spend } from './limits.ts';
import { isOwner, mustBeOpen, personFor } from './people.ts';
import { Refused } from './refused.ts';
import { approve, approveComment, at, commentReported, count, deleteComment, erase, findComment, isId, read, reported, takeDown, type PrivateClip } from './store.ts';
import { checkNickname, checkWords } from './words.ts';

export interface Caller {
  /** From the Google account, or from the game when they aren't signed in. */
  uid: string | undefined;
  google: boolean;
  /** Stands for their internet address (addressKey). */
  address: string;
}

type Ask = Record<string, unknown>;

const GONE = "This clip isn't here any more.";

function idOf(x: unknown): string {
  if (!isId(x)) throw new Refused('invalid-argument', GONE);
  return x;
}

async function join(who: Caller, ask: Ask) {
  if (!who.uid || !who.google) throw new Refused('unauthenticated', 'Sign in with Google first.', 'signin');
  const known = await read<ClipsPerson>(`people/${who.uid}`);
  if (known?.banned) throw new Refused('permission-denied', "This account can't post, comment or upvote any more.");
  if (ask.over13 !== true) throw new Refused('failed-precondition', 'You have to be 13 or older.');
  if (ask.rules !== RULES_VERSION) throw new Refused('failed-precondition', 'Accept the rules first. If you did, reload the page: they have changed.');
  const name = checkNickname(ask.name, NICKNAME.min, NICKNAME.max);
  await spend(who.uid, 'names', LIMITS.namesADay, 'You changed your nickname a lot today. Try again tomorrow.');
  await at(`people/${who.uid}`).update({ name, rules: RULES_VERSION, joinedAt: known?.joinedAt ?? Date.now() });
  return { name };
}

async function vote(who: Caller, ask: Ask) {
  const me = await personFor(who.uid, who.google), id = idOf(ask.id), up = ask.up === true;
  if (!(await read(`public/${id}`))) throw new Refused('not-found', GONE);
  const mine = at(`votes/${me.uid}/${id}`);
  let had = false;
  await mine.transaction((v: boolean | null) => {
    had = v === true;
    return up ? true : null;
  });
  if (had !== up && !(await count(id, { votes: up ? 1 : -1 }))) {
    await mine.remove();
    throw new Refused('not-found', GONE);
  }
  return { up };
}

async function comment(who: Caller, ask: Ask) {
  const me = await personFor(who.uid, who.google), id = idOf(ask.id);
  const text = checkWords(ask.text, COMMENT_MAX, 'comment');
  if (!text) throw new Refused('invalid-argument', 'Write something first.');
  if (!(await read(`public/${id}`))) throw new Refused('not-found', GONE);
  const now = Date.now();
  const { committed } = await at(`people/${me.uid}/lastCommentAt`).transaction((last: number | null) => (last !== null && now - last < LIMITS.commentEveryMs ? undefined : now));
  if (!committed) throw new Refused('resource-exhausted', `Wait ${LIMITS.commentEveryMs / 1000} seconds between comments.`);
  await spend(me.uid, 'comments', LIMITS.commentsADay, 'That was a lot of comments today. Try again tomorrow.');
  const cid = at(`comments/${id}`).push().key!;
  await at('').update({ [`comments/${id}/${cid}`]: { by: me.uid, name: me.name, text, at: now }, [`people/${me.uid}/said/${id}/${cid}`]: true });
  if (!(await count(id, { comments: 1 }))) {
    await deleteComment(id, cid);
    throw new Refused('not-found', GONE);
  }
  return { id: cid };
}

/** Anyone can report, with or without an account. */
async function report(who: Caller, ask: Ask) {
  const id = idOf(ask.id), why = ask.why as ReportReason, cid = ask.comment === undefined ? null : idOf(ask.comment);
  if (!who.uid) throw new Refused('unauthenticated', 'Reload the page and try again.');
  if (!REPORT_REASONS.includes(why)) throw new Refused('invalid-argument', 'Pick what is wrong with it.');
  if (!(await read(cid ? `comments/${id}/${cid}` : `public/${id}`))) throw new Refused('not-found', cid ? "This comment isn't here any more." : GONE);
  const refusal = 'You reported a lot today. Try again tomorrow.';
  await spend(who.uid, 'reports', LIMITS.reportsADay, refusal);
  await spend(who.address, 'reports', LIMITS.reportsADayFromOneAddress, refusal);
  const list = at(cid ? `private/${id}/comments/${cid}/reports` : `private/${id}/reports`);
  // Once each, however often they press it.
  await list.child(who.uid).set(why);
  const many = (await list.get()).numChildren() >= LIMITS.reportsToHide;
  if (cid) {
    if (many) await commentReported(id, cid);
  } else if (why === 'me' || many) await reported(id, why === 'me' ? 'me' : 'reports');
  return {};
}

/** Your own clip or comment, or a clip someone posted of you. The owner can remove anything. */
async function remove(who: Caller, ask: Ask) {
  const id = idOf(ask.id), clip = await read<PrivateClip>(`private/${id}`);
  const no = new Refused('permission-denied', "You can't remove this.");
  if (!who.uid || !clip) throw no;
  const theirs = who.uid === clip.author || who.uid === clip.target || (await isOwner(who.uid));
  if (ask.comment !== undefined) {
    const cid = idOf(ask.comment), found = await findComment(id, cid);
    if (!found) return {};
    if (!theirs && found.comment.by !== who.uid) throw no;
    await deleteComment(id, cid);
    return {};
  }
  if (!theirs) throw no;
  if (clip.state === 'checking') throw new Refused('failed-precondition', 'This clip is still being posted. Try again in a minute.');
  if (clip.state !== 'removed' && clip.state !== 'refused') await takeDown(id);
  return {};
}

/** Deletes the account and everything it put on the page. */
async function leave(who: Caller) {
  if (!who.uid || !who.google) throw new Refused('unauthenticated', 'Sign in with Google first.', 'signin');
  const banned = (await read<boolean>(`people/${who.uid}/banned`)) === true;
  await erase(who.uid);
  const votes = Object.keys((await read<Record<string, true>>(`votes/${who.uid}`)) ?? {});
  for (const id of votes) await count(id, { votes: -1 });
  // A ban stays, or deleting the account would be the way around it.
  await at('').update({ [`votes/${who.uid}`]: null, [`people/${who.uid}`]: banned ? { banned: true } : null });
  if (!banned) await getAuth().deleteUser(who.uid);
  return {};
}

// ---------- the owner ----------

async function review(ask: Ask) {
  const key = idOf(ask.key), item = await read<{ kind: 'clip' | 'comment'; clip: string }>(`review/${key}`);
  if (!item) return {};
  const fine = ask.verdict === 'approve';
  if (!fine && ask.verdict !== 'delete') throw new Refused('invalid-argument', 'Approve it or delete it.');
  if (item.kind === 'comment') await (fine ? approveComment : deleteComment)(item.clip, key);
  else await (fine ? approve : takeDown)(key);
  return {};
}

async function ban(ask: Ask) {
  const uid = ask.uid;
  if (typeof uid !== 'string' || !/^[\w-]{6,128}$/.test(uid)) throw new Refused('invalid-argument', 'Which account?');
  if (await isOwner(uid)) throw new Refused('invalid-argument', "You can't ban yourself.");
  await at(`people/${uid}/banned`).set(true);
  await erase(uid);
  return {};
}

export async function act(who: Caller, ask: unknown): Promise<object> {
  const a = (ask ?? {}) as Ask, what = a.do;
  if (what === 'review' || what === 'ban' || what === 'open') {
    if (!(await isOwner(who.uid))) throw new Refused('permission-denied', 'Only the owner can do this.');
    if (what === 'review') return review(a);
    if (what === 'ban') return ban(a);
    await at('open').set(a.open === true);
    return {};
  }
  // Taking your own things down always works, even with the page off.
  if (what === 'remove') return remove(who, a);
  if (what === 'leave') return leave(who);
  await mustBeOpen(who.uid);
  if (what === 'join') return join(who, a);
  if (what === 'vote') return vote(who, a);
  if (what === 'comment') return comment(who, a);
  if (what === 'report') return report(who, a);
  throw new Refused('invalid-argument', 'Reload the page and try again.');
}

