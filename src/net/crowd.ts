// How many people play this: everyone who has ever been in a match, every match that was started, and
// who has the game open now. It's all kept in the database under `crowd`:
//   played        the number of phones that have been in a match that started
//   who/<uid>     the match each of them was counted in, so nobody is counted twice (only they can read it)
//   games         the number of matches that were started. Play again makes it another one
//   counted/<code> when that game's last counted match started, so none is counted twice
//   latest        the game that was counted last
//   online/<id>   when each open page last said it's there. The id is made up for that visit.
//   phones/<id>   whose page that is, so that only they can take it away (nobody can read it)
import { get, increment, onDisconnect, onValue, push, ref, serverTimestamp, update } from 'firebase/database';
import { onlineNow } from './crowdCount.ts';
import { database, serverNow } from './firebase.ts';

/** An open page says it's still there this often (ms). */
const STAMP_MS = 10 * 60_000;

export interface Crowd {
  /** Null until it's known. */
  played: number | null;
  games: number | null;
  online: number | null;
}

let here = false;

/** Says that this phone has the game open, until the page closes or the connection drops. */
export function comeOnline(uid: string) {
  if (here) return;
  here = true;
  const crowd = ref(database(), 'crowd'), id = push(crowd).key!;
  let connected = false;
  const stamp = () => {
    if (connected) update(crowd, { [`online/${id}`]: serverTimestamp(), [`phones/${id}`]: uid }).catch(() => {});
  };
  onValue(ref(database(), '.info/connected'), (s) => {
    connected = s.val() === true;
    // The server is told what to do when we're gone before it's told that we're here. It takes the
    // two away one after the other, so the rules let them go in any order.
    if (connected) onDisconnect(crowd).update({ [`online/${id}`]: null, [`phones/${id}`]: null }).then(stamp, () => {});
  });
  setInterval(stamp, STAMP_MS);
}

/** Counts this phone as one that has played, the first time it's in a match that has started. */
export async function countPlayer(uid: string, code: string) {
  const crowd = ref(database(), 'crowd');
  try {
    if ((await get(ref(database(), `crowd/who/${uid}`))).exists()) return;
    await update(crowd, { played: increment(1), [`who/${uid}`]: code });
  } catch {
    // Offline, or the match is over already. The next match counts.
  }
}

/** Counts a match that has started (at `startAt`). Only the host's phone does this. */
export async function countGame(code: string, startAt: number) {
  try {
    if ((await get(ref(database(), `crowd/counted/${code}`))).val() === startAt) return;
    await update(ref(database(), 'crowd'), { games: increment(1), latest: code, [`counted/${code}`]: startAt });
  } catch {
    // Offline, or the match is over already.
  }
}

/** Calls back with the numbers whenever one changes. */
export function watchCrowd(cb: (crowd: Crowd) => void): () => void {
  let played: number | null = null, games: number | null = null, stamps: Record<string, number> | null = null, loaded = false;
  const tell = () => cb({ played, games, online: loaded ? onlineNow(stamps, serverNow()) : null });
  const offs = [
    onValue(ref(database(), 'crowd/played'), (s) => { played = Number(s.val()) || 0; tell(); }, () => {}),
    onValue(ref(database(), 'crowd/games'), (s) => { games = Number(s.val()) || 0; tell(); }, () => {}),
    onValue(ref(database(), 'crowd/online'), (s) => { stamps = s.val(); loaded = true; tell(); }, () => {}),
  ];
  const timer = setInterval(tell, 60_000);
  return () => {
    offs.forEach((off) => off());
    clearInterval(timer);
  };
}
