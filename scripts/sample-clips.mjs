// Puts the example replays on the emulators as if three people had posted them, so there's
// something to vote on. Never on the website: these are the emulators' own addresses.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayRankOf, rankOf } from '../src/clips/api.ts';

const DB = `http://${process.env.FIREBASE_DATABASE_EMULATOR_HOST ?? '127.0.0.1:9000'}`, FILES = 'http://127.0.0.1:9199';
const files = join(dirname(fileURLToPath(import.meta.url)), '../public/examples'), headers = { authorization: 'Bearer owner' };

export const SAMPLES = [
  { name: 'Maya', caption: 'Never fired back', votes: 24 },
  { name: 'Sam', caption: 'Lasted 6 seconds', votes: 17 },
  { name: 'Jordan', caption: 'Got you from 12 m', votes: 9 },
];
const put = async (path, value, method = 'PUT') => {
  const r = await fetch(`${DB}/clips/${path}.json?ns=demo-laser-tag-default-rtdb`, { method, headers, body: JSON.stringify(value) });
  if (!r.ok) throw new Error(`The emulator said ${r.status} to ${path}`);
};

/** `ago`: how long ago they were posted (ms). */
export async function addSamples(list = SAMPLES, ago = 0) {
  const pub = {}, priv = {};
  for (const [i, s] of list.entries()) {
    const id = `-Sample${i}00000`, file = `sample${i}`, at = Date.now() - ago - i * 1000;
    for (const [kind, type, from] of [['.mp4', 'video/mp4', `${i + 1}.mp4`], ['.jpg', 'image/jpeg', `${i + 1}.jpg`], ['-wide.jpg', 'image/jpeg', `${i + 1}.jpg`]]) {
      const r = await fetch(`${FILES}/upload/storage/v1/b/demo-laser-tag.appspot.com/o?uploadType=media&name=${encodeURIComponent(`clips/${file}${kind}`)}`, { method: 'POST', headers: { ...headers, 'content-type': type }, body: readFileSync(join(files, from)) });
      if (!r.ok) throw new Error(`Storage said ${r.status}`);
    }
    pub[id] = { by: `sample-${i}`, name: s.name, caption: s.caption, at, secs: 7, votes: s.votes, comments: 0, rank: rankOf(at, s.votes), day: dayRankOf(at, s.votes), file };
    priv[id] = { state: 'live', at, author: `sample-${i}`, shooter: 's', target: 't' };
  }
  await put('public', pub, 'PATCH');
  await put('private', priv, 'PATCH');
}
