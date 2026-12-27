// Your account on the clips page: Google, asked for only when you post, comment or upvote.
import { GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signInWithPopup, signOut as leave } from 'firebase/auth';
import { off, onValue, ref } from 'firebase/database';
import { useSyncExternalStore } from 'react';
import { clipsConnection, usingEmulators } from '../net/firebase.ts';
import { load, save } from '../ui/storage.ts';
import { RULES_VERSION, type ClipsPerson } from './api.ts';

export interface Account {
  /** False until this phone knows whether you're signed in. */
  known: boolean;
  uid: string | null;
  /** Null without an account on the page yet. */
  person: ClipsPerson | null;
  /** This is the page's owner. */
  owner: boolean;
}

let now: Account = { known: false, uid: null, person: null, owner: false };
const listeners = new Set<() => void>();
const set = (change: Partial<Account>) => {
  now = { ...now, ...change };
  for (const fn of listeners) fn();
};

let watching = false;
/** Starts with the first screen that needs it. Signing in has to open a window straight from a tap, so everything is loaded before that. */
function watch() {
  if (watching) return;
  watching = true;
  const { auth, db } = clipsConnection();
  let stop = () => {};
  onAuthStateChanged(auth, (user) => {
    stop();
    if (!user) return set({ known: true, uid: null, person: null, owner: false });
    const me = ref(db, `clips/people/${user.uid}`), boss = ref(db, `clips/admins/${user.uid}`);
    set({ uid: user.uid, person: null, owner: false });
    onValue(me, (s) => set({ known: true, person: s.val() as ClipsPerson | null }), () => set({ known: true }));
    onValue(boss, (s) => set({ owner: s.val() === true }), () => {});
    stop = () => {
      off(me);
      off(boss);
    };
  });
}

export function useAccount(): Account {
  return useSyncExternalStore((fn) => {
    watch();
    listeners.add(fn);
    return () => void listeners.delete(fn);
  }, () => now);
}

export const account = () => now;

/** Has a nickname and accepted the rules as they are now. */
export const hasJoined = (a: Account) => !!a.uid && !!a.person?.name && a.person.rules === RULES_VERSION;

/** Opens Google's window. Call it straight from a tap, or the browser blocks it. */
export async function signIn(): Promise<void> {
  const { auth } = clipsConnection();
  if (usingEmulators) {
    // The emulators have no Google: every browser gets an account of its own.
    const sub = load('testAccount') || `test-${Math.random().toString(36).slice(2)}`;
    save('testAccount', sub);
    await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub, email: `${sub}@example.com`, email_verified: true })));
    return;
  }
  const google = new GoogleAuthProvider();
  google.setCustomParameters({ prompt: 'select_account' });
  await signInWithPopup(auth, google);
}

/** Why signing in didn't work, or null if they just closed the window. */
export function signInProblem(e: unknown): string | null {
  const code = (e as { code?: string }).code ?? '';
  if (/popup-closed-by-user|cancelled-popup-request|user-cancelled/.test(code)) return null;
  if (code === 'auth/popup-blocked') return "Your browser blocked Google's window. Allow pop-ups for this page, then try again.";
  if (code === 'auth/network-request-failed') return 'No connection. Check it and try again.';
  return "Signing in didn't work. Try again.";
}

export const signOut = () => leave(clipsConnection().auth);
