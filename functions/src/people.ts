// Who is asking. The clips page has its own accounts (Google), apart from the nameless one every
// phone plays with, so signing in never touches a match.
import type { DecodedIdToken } from 'firebase-admin/auth';
import { RULES_VERSION, type ClipsPerson } from '../../src/clips/api.ts';
import { Refused } from './refused.ts';
import { read } from './store.ts';

export const isGoogle = (token: Pick<DecodedIdToken, 'firebase'> | undefined): boolean => token?.firebase.sign_in_provider === 'google.com';

/** Someone who can post, comment and upvote: signed in, with a nickname, past the rules, not banned. */
export async function personFor(uid: string | undefined, google: boolean): Promise<ClipsPerson & { uid: string }> {
  if (!uid || !google) throw new Refused('unauthenticated', 'Sign in with Google first.', 'signin');
  const person = await read<ClipsPerson>(`people/${uid}`);
  if (person?.banned) throw new Refused('permission-denied', "This account can't post, comment or upvote any more.");
  if (!person?.name || person.rules !== RULES_VERSION) throw new Refused('failed-precondition', 'Pick a nickname and accept the rules first.', 'join');
  return { ...person, uid };
}

export async function isOwner(uid: string | undefined): Promise<boolean> {
  return !!uid && (await read<boolean>(`admins/${uid}`)) === true;
}

/** The page's off switch. It stays on for the owner, who can try things out before anyone else. */
export async function mustBeOpen(uid: string | undefined) {
  if ((await read<boolean>('open')) !== true && !(await isOwner(uid))) throw new Refused('unavailable', 'Clips are closed right now. Try again later.');
}
