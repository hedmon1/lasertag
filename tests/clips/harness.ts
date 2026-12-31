// Shared setup for the clips server's tests: accounts, games with a kill in them, a real video,
// and a stand-in for Google's picture check. Everything runs in the emulators.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SafeSearch } from '../../functions/src/look.ts';
import { RULES_VERSION, dayRankOf, rankOf, type ClipCard, type ClipsRequest, type PostRequest } from '../../src/clips/api.ts';

const PROJECT = 'demo-laser-tag';
const DB = `http://127.0.0.1:9000`, AUTH = 'http://127.0.0.1:9099';
export const FUNCTIONS = `http://127.0.0.1:5001/${PROJECT}/us-central1`;
export const STORAGE = 'http://127.0.0.1:9199', BUCKET = `${PROJECT}.appspot.com`;
export const ffmpeg = createRequire(new URL('../../functions/package.json', import.meta.url))('ffmpeg-static') as string;

// ---------- the database, past its rules ----------

const dbCall = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${DB}/${path}.json?ns=${PROJECT}-default-rtdb`, { method, headers: { authorization: 'Bearer owner' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
  return r.json();
};
export const read = (path: string): Promise<any> => dbCall('GET', path);
export const write = (path: string, value: unknown) => dbCall('PUT', path, value);

export async function reset() {
  await write('', null);
  await write('clips/open', true);
  vision.reply = clear;
  vision.asked = [];
}

// ---------- people ----------

export interface Account {
  uid: string;
  token: string;
}
const auth = async (what: string, body: object): Promise<Account> => {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:${what}?key=demo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = (await r.json()) as { localId: string; idToken: string };
  if (!r.ok) throw new Error(JSON.stringify(j));
  return { uid: j.localId, token: j.idToken };
};
let n = 0;
/** The nameless account a phone plays with. */
export const phone = () => auth('signUp', { returnSecureToken: true });
export const google = () => {
  const sub = `g${Date.now()}${n++}`;
  const claims = JSON.stringify({ sub, email: `${sub}@example.com`, email_verified: true });
  return auth('signInWithIdp', { requestUri: 'http://localhost', returnSecureToken: true, returnIdpCredential: true, postBody: `providerId=google.com&id_token=${encodeURIComponent(claims)}` });
};
/** Signed in, with a nickname, past the rules. */
export async function member(name: string): Promise<Account> {
  const who = await google();
  await write(`clips/people/${who.uid}`, { name, rules: RULES_VERSION, joinedAt: Date.now() });
  return who;
}
export async function owner(): Promise<Account> {
  const who = await member('Boss');
  await write(`clips/admins/${who.uid}`, true);
  return who;
}

// ---------- the functions ----------

export interface Answer {
  ok: boolean;
  status: number;
  /** What it returned, or the refusal. */
  body: any;
  message: string;
  need: string | undefined;
}

export async function call(who: Account | null, ask: ClipsRequest | object, address = '1.2.3.4'): Promise<Answer> {
  const r = await fetch(`${FUNCTIONS}/clips`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': address, ...(who ? { authorization: `Bearer ${who.token}` } : {}) },
    body: JSON.stringify({ data: ask }),
  });
  const j = (await r.json()) as any;
  return { ok: r.ok, status: r.status, body: j.result, message: j.error?.message ?? '', need: j.error?.details?.need };
}

export interface Sent extends Partial<PostRequest> {
  account: Account | null;
  game: Account | null;
  video?: Uint8Array;
  method?: string;
}
export async function send({ account, game, video = clip(), method = 'POST', ...request }: Sent): Promise<Answer> {
  const r = await fetch(`${FUNCTIONS}/postClip`, {
    method,
    headers: {
      'content-type': 'video/mp4',
      ...(account ? { authorization: `Bearer ${account.token}` } : {}),
      ...(game ? { 'x-game-token': game.token } : {}),
      'x-clip': encodeURIComponent(JSON.stringify({ caption: 'Got you from 14 m', names: ['Ann', 'Bob'], ...request })),
    },
    body: method === 'POST' ? (video as unknown as BodyInit) : undefined,
  });
  const j = (await r.json()) as any;
  return { ok: r.ok, status: r.status, body: j, message: j.error?.message ?? '', need: j.error?.need };
}

// ---------- a match with a kill, and a clip that's up ----------

export const shotId = () => `-Test${Date.now().toString(36)}${(n++).toString(36).padStart(4, '0')}`;

/** Ann got Bob: their phones, and what a post needs to say about it. */
export async function kill(over: { at?: number } = {}) {
  const [ann, bob] = await Promise.all([phone(), phone()]);
  const shot = shotId(), code = 'ABCD';
  await write(`games/${code}/kills/${shot}`, { by: ann.uid, target: bob.uid, at: over.at ?? Date.now() });
  return { ann, bob, code, shot };
}

/** A clip on the page, without the work of making it. */
export async function clipUp(author: Account, over: Partial<ClipCard> = {}) {
  const [shooter, target] = await Promise.all([phone(), phone()]);
  const id = shotId(), at = Date.now(), file = `file${id}`;
  const card: ClipCard = { by: author.uid, name: 'Ann', caption: 'Payback', at, secs: 8, votes: 0, comments: 0, rank: rankOf(at, 0), day: dayRankOf(at, 0), file, ...over };
  await write(`clips/public/${id}`, card);
  await write(`clips/private/${id}`, { state: 'live', at, author: author.uid, shooter: shooter.uid, target: target.uid });
  await write(`clips/people/${author.uid}/posts/${id}`, 'live');
  await write(`clips/starring/${target.uid}/${id}`, { name: 'Ann', at });
  await Promise.all(['.mp4', '.jpg', '-wide.jpg'].map((kind) => putFile(`clips/${file}${kind}`)));
  return { id, card, shooter, target };
}

// ---------- files ----------

/** Puts a file in Storage past its rules. */
export async function putFile(path: string) {
  const r = await fetch(`${STORAGE}/upload/storage/v1/b/${BUCKET}/o?uploadType=media&name=${encodeURIComponent(path)}`, { method: 'POST', headers: { authorization: 'Bearer owner', 'content-type': 'image/jpeg' }, body: 'x' });
  if (!r.ok) throw new Error(`putFile ${r.status}`);
}
/** Opens a file the way a phone does. */
export const open = (path: string, headers: Record<string, string> = {}) => fetch(`${STORAGE}/v0/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media`, { headers });
export async function files(): Promise<string[]> {
  const r = await fetch(`${STORAGE}/storage/v1/b/${BUCKET}/o?prefix=clips/`, { headers: { authorization: 'Bearer owner' } });
  return (((await r.json()) as any).items ?? []).map((f: any) => f.name);
}

// ---------- video ----------

export const dir = mkdtempSync(join(tmpdir(), 'clips-test-'));
const made = new Map<string, Uint8Array>();
/** Makes a video with ffmpeg. Like the game's own unless told otherwise. */
export function clip({ w = 720, h = 1280, secs = 8, codec = ['-c:v', 'libx264', '-profile:v', 'baseline', '-preset', 'ultrafast'], extra = [] as string[], ext = 'mp4' } = {}): Uint8Array {
  const key = JSON.stringify([w, h, secs, codec, extra, ext]);
  if (!made.has(key)) {
    const file = join(dir, `${made.size}.${ext}`);
    execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=${w}x${h}:r=30`, '-f', 'lavfi', '-i', 'sine=440:sample_rate=48000', '-t', String(secs), ...codec, '-pix_fmt', 'yuv420p', '-c:a', 'aac', ...extra, file]);
    made.set(key, readFileSync(file));
  }
  return made.get(key)!;
}

// ---------- Google's picture check ----------

export const clear: SafeSearch = { adult: 'VERY_UNLIKELY', racy: 'UNLIKELY' };
/** `reply` is what it says of every picture, a list for one each, or a status to fail with. */
export const vision: { reply: SafeSearch | SafeSearch[] | number; asked: Buffer[][]; server: Server | null } = { reply: clear, asked: [], server: null };

export async function startVision() {
  vision.server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (d) => parts.push(d)).on('end', () => {
      const { requests } = JSON.parse(Buffer.concat(parts).toString()) as { requests: { image: { content: string } }[] };
      vision.asked.push(requests.map((r) => Buffer.from(r.image.content, 'base64')));
      const { reply } = vision;
      if (typeof reply === 'number') return void res.writeHead(reply).end('{}');
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ responses: requests.map((_, i) => ({ safeSearchAnnotation: Array.isArray(reply) ? reply[i] : reply })) }));
    });
  });
  await new Promise<void>((done) => vision.server!.listen(4639, '127.0.0.1', done));
}
export const stopVision = () => new Promise<void>((done) => (vision.server ? void vision.server.close(() => done()) : done()));
