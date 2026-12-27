// Firebase setup. Two modes:
//   - Real project: when VITE_FIREBASE_* values are set (see .env.example).
//   - Emulators (default): the local Auth and Database emulators. Over https (phones on the
//     same Wi-Fi) everything goes through the Vite dev server's proxy, because a secure page
//     can't open plain ws:// connections (see socketShim.ts). Over http://localhost it
//     connects directly.
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { browserLocalPersistence, connectAuthEmulator, getAuth, indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, signInAnonymously, type Auth, type User } from 'firebase/auth';
import { IN_APP } from '../native.ts';
import { connectDatabaseEmulator, forceWebSockets, getDatabase, onValue, ref, type Database } from 'firebase/database';

const env = import.meta.env;
const EMU_NAMESPACE = 'demo-laser-tag-default-rtdb';

export const usingEmulators = !env.VITE_FIREBASE_API_KEY || new URLSearchParams(location.search).has('emu');

export interface Connection {
  app: FirebaseApp;
  auth: Auth;
  db: Database;
}

/**
 * The usual getAuth() also gets ready for Google's window, which loads a page that never answers
 * inside an app, and then nobody is ever signed in. The app has no Google sign-in, so it does without.
 */
const authOf = (app: FirebaseApp) => (IN_APP ? initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] }) : getAuth(app));

const secure = location.protocol === 'https:';
// Overridable so tests can run beside a dev server that already holds the default ports.
const dbPort = Number(env.VITE_EMU_DB_PORT ?? 9000);
const authPort = Number(env.VITE_EMU_AUTH_PORT ?? 9099);
export const EMU_PROJECT = 'demo-laser-tag';

function open(name?: string): Connection {
  if (!usingEmulators) {
    const app = initializeApp({
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      databaseURL: env.VITE_FIREBASE_DATABASE_URL,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    }, name);
    return { app, auth: authOf(app), db: getDatabase(app) };
  }
  const databaseURL = secure
    ? `${location.origin}/?ns=${EMU_NAMESPACE}`
    : `http://${location.hostname}:${dbPort}/?ns=${EMU_NAMESPACE}`;
  // Long polling would also follow the emulator's redirect to its own address; sockets are
  // kept on the proxy by socketShim.ts.
  if (secure) forceWebSockets();
  const app = initializeApp({ apiKey: 'demo-key', projectId: EMU_PROJECT, databaseURL }, name);
  const auth = authOf(app), db = getDatabase(app);
  if (secure) {
    connectAuthEmulator(auth, location.origin, { disableWarnings: true });
  } else {
    connectAuthEmulator(auth, `http://${location.hostname}:${authPort}`, { disableWarnings: true });
    connectDatabaseEmulator(db, location.hostname, dbPort);
  }
  return { app, auth, db };
}

let game: Connection | null = null;
const main = () => (game ??= open());

let page: Connection | null = null;
/**
 * The clips page has a connection of its own, for its Google accounts. Signing in there doesn't
 * touch the nameless account this phone plays with, so it can't throw anyone out of a match.
 */
export const clipsConnection = () => (page ??= open('clips'));

export function database(): Database {
  return main().db;
}

let userPromise: Promise<User> | null = null;

/** Signs in anonymously once per device; the same identity survives reloads. */
export function currentUser(): Promise<User> {
  const { auth } = main();
  if (!userPromise) {
    userPromise = new Promise<User>((resolve, reject) => {
      const stop = onAuthStateChanged(auth, (u) => {
        if (u) {
          stop();
          resolve(u);
        }
      }, reject);
      signInAnonymously(auth).catch((e) => {
        stop();
        userPromise = null;
        reject(e);
      });
    });
  }
  return userPromise;
}

// Server clock: every game time (start, end, death, respawn) is server time.
let offset = 0;
/** Measured by a phone about to duel, which needs it closer than Firebase gets it. */
let measured: number | null = null;
let offsetWatching = false;

export function watchServerTime() {
  if (offsetWatching) return;
  offsetWatching = true;
  onValue(ref(database(), '.info/serverTimeOffset'), (s) => {
    offset = Number(s.val()) || 0;
  });
}

/**
 * Sets the server clock from round trips: `stamp` has the server write its time and gives it back.
 * Firebase only reads the time once, as it connects, and is off by however long the page was busy
 * then (a quarter of a second in tests). The quickest trip is the closest.
 */
export async function measureClock(stamp: () => Promise<number>, trips = 5) {
  let quickest = Infinity;
  for (let i = 0; i < trips; i++) {
    const from = Date.now(), at = await stamp(), to = Date.now();
    if (to - from >= quickest) continue;
    quickest = to - from;
    measured = at - (from + to) / 2;
  }
}

export function serverNow(): number {
  return Date.now() + (measured ?? offset);
}
