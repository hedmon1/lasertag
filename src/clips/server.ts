// How the clips page talks to its server: requests, posting, and where the files are.
import { onValue, ref, set } from 'firebase/database';
import { useEffect, useState } from 'react';
import { EMU_PROJECT, clipsConnection, currentUser, database, usingEmulators } from '../net/firebase.ts';
import { load, save } from '../ui/storage.ts';
import type { ClipsRequest, Need, PostReply, PostRequest } from './api.ts';

const env = import.meta.env;
const secure = location.protocol === 'https:';
const project = usingEmulators ? EMU_PROJECT : env.VITE_FIREBASE_PROJECT_ID;
const bucket = usingEmulators ? `${EMU_PROJECT}.appspot.com` : (env.VITE_FIREBASE_STORAGE_BUCKET ?? `${project}.firebasestorage.app`);
/** On phones the emulators are behind the dev server, like the database. */
const local = (port: number) => (secure ? location.origin : `http://${location.hostname}:${port}`);

export const functionUrl = (name: string) => (usingEmulators ? `${local(5001)}/${project}/us-central1/${name}` : `https://us-central1-${project}.cloudfunctions.net/${name}`);

export type FileKind = '.mp4' | '.jpg' | '-wide.jpg';
export const fileUrl = (file: string, kind: FileKind) =>
  `${usingEmulators ? local(9199) : 'https://firebasestorage.googleapis.com'}/v0/b/${bucket}/o/${encodeURIComponent(`clips/${file}${kind}`)}?alt=media`;

/** The server said no, in words for the person. `need`: what they have to do first. */
export class ClipsError extends Error {
  need: Need | undefined;
  constructor(message: string, need?: Need) {
    super(message);
    this.need = need;
  }
}
const OFFLINE = 'No connection. Check it and try again.';

type As = 'account' | 'game';

/** The account's token, or the one of this phone's nameless game account. */
async function tokenOf(as: As): Promise<string | null> {
  const user = as === 'account' ? clipsConnection().auth.currentUser : await currentUser();
  return user ? user.getIdToken() : null;
}

/** Asks the server for something, as your account or as this phone. */
export async function ask<T = object>(request: ClipsRequest, as: As = 'account'): Promise<T> {
  let r: Response;
  try {
    const token = await tokenOf(as);
    r = await fetch(functionUrl('clips'), { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ data: request }) });
  } catch {
    throw new ClipsError(OFFLINE);
  }
  const reply = (await r.json().catch(() => null)) as { result?: T; error?: { message?: string; details?: { need?: Need } } } | null;
  if (r.ok && reply && 'result' in reply) return reply.result as T;
  throw new ClipsError(reply?.error?.message ?? 'Something went wrong. Try again.', reply?.error?.details?.need);
}

/** Sends a clip. `onProgress` goes from 0 to 1 while it uploads; after that the server checks it, which takes a few seconds. */
export async function postClip(video: Blob, request: PostRequest, onProgress: (done: number) => void): Promise<PostReply> {
  const [account, player] = await Promise.all([tokenOf('account'), tokenOf('game')]).catch(() => {
    throw new ClipsError(OFFLINE);
  });
  return new Promise((resolve, reject) => {
    // fetch() can't say how far an upload is.
    const x = new XMLHttpRequest();
    x.open('POST', functionUrl('postClip'));
    x.timeout = 180_000;
    x.setRequestHeader('content-type', 'video/mp4');
    if (account) x.setRequestHeader('authorization', `Bearer ${account}`);
    if (player) x.setRequestHeader('x-game-token', player);
    x.setRequestHeader('x-clip', encodeURIComponent(JSON.stringify(request)));
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => {
      try {
        const reply = JSON.parse(x.responseText) as PostReply & { error?: { message: string; need?: Need } };
        if (x.status === 200) resolve(reply);
        else reject(new ClipsError(reply.error?.message ?? 'Something went wrong. Try again.', reply.error?.need));
      } catch {
        reject(new ClipsError('Something went wrong. Try again.'));
      }
    };
    x.onerror = x.ontimeout = () => reject(new ClipsError(OFFLINE));
    x.send(video);
  });
}

/**
 * Whether the page is open (clips/open). Until the answer is there it goes by last time, so a menu
 * doesn't jump. Before the server is set up there's no answer but no, and nothing about clips shows.
 */
export function useClipsOpen(): boolean {
  const [open, setOpen] = useState(() => load('clipsOpen') === 'yes');
  useEffect(
    () =>
      onValue(ref(database(), 'clips/open'), (s) => {
        setOpen(s.val() === true);
        save('clipsOpen', s.val() === true ? 'yes' : 'no');
      }, () => setOpen(false)),
    [],
  );
  return open;
}

/** "Clips of you: can't be posted", for whoever plays on this phone. The server asks for it with every post. */
export function useOptOut(uid: string): boolean {
  const [out, setOut] = useState(false);
  useEffect(() => onValue(ref(database(), `clips/optOut/${uid}`), (s) => setOut(s.val() === true), () => {}), [uid]);
  return out;
}

export const setOptOut = (uid: string, out: boolean) => set(ref(database(), `clips/optOut/${uid}`), out ? true : null).catch(() => {});
