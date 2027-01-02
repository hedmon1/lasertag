// Every write the game makes. database.rules.json is the authority; these build exactly the
// shapes it accepts (tests/rules exercises the same shapes against the emulator).
import {
  get, increment, onDisconnect, onValue, push, ref, serverTimestamp, set, update, type DatabaseReference,
} from 'firebase/database';
import { database, measureClock, serverNow } from './firebase.ts';
import { DEFAULT_RULES, RULES_FOR, freshLife, isDuel, lifeAfterHit, shotDamage, type GameMode, type GameRules, type Life } from '../game/rules.ts';
import { DUEL, timesFor } from '../game/duel.ts';
import { gunDoc, type GunDoc, type GunId } from '../game/guns.ts';
import { FLASH } from '../game/flash.ts';
import { grenadeDamage } from '../game/grenade.ts';
import type { ShotRecord } from '../game/score.ts';

export type GameState = 'lobby' | 'live' | 'ended';

export interface Meta {
  host: string;
  state: GameState;
  createdAt: number;
  startAt?: number;
  endAt?: number;
  rules: GameRules;
}

export interface PlayerDoc {
  name: string;
  joinedAt: number;
  slot: number;
  life: Life;
  fired: number;
  lastShotAt: number;
  /** Server time of your last flashbang throw, 0 if none; missing in games from before flashbangs. */
  lastFlashAt?: number;
  /** Server time of your last grenade throw, 0 if none; the other phone hears it coming. */
  lastGrenadeAt?: number;
  /** The throw (its lastGrenadeAt) that already hit someone. */
  grenadeHitOf?: number;
  /** Written to time the trip to the server (syncClock). */
  clock?: number;
  /** Picked in the Armory; locked while a game is live. */
  gun?: GunDoc;
  online?: boolean;
}

export type Players = Record<string, PlayerDoc>;
export type { ShotRecord };

/** A flashbang that caught someone. */
export interface FlashRecord {
  id: string;
  by: string;
  target: string;
  /** Estimated distance, 0 when unknown. */
  dist: number;
  at: number;
}

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const COUNTDOWN_MS = 5000;
/** Two players for now: seat 0 is the host, seat 1 the opponent. */
export const SEATS = 2;

const gameRef = (code: string, path = ''): DatabaseReference => ref(database(), `games/${code}${path ? '/' + path : ''}`);

export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
}

export function isGameCode(code: string): boolean {
  return /^[A-HJ-NP-Z]{4}$/.test(code);
}

function randomCode(): string {
  let s = '';
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  for (const b of bytes) s += CODE_LETTERS[b % CODE_LETTERS.length];
  return s;
}

export function cleanName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, 16);
}

function newPlayer(name: string, rules: GameRules, seat: number, gun: GunId) {
  return {
    name: cleanName(name),
    joinedAt: serverTimestamp(),
    slot: seat,
    life: freshLife(rules),
    fired: 0,
    lastShotAt: 0,
    lastFlashAt: 0,
    lastGrenadeAt: 0,
    gun: gunDoc(gun),
    online: true,
  };
}

/** Creates a game with a fresh 4-letter code, joins it as host, and returns the code. */
export async function createGame(uid: string, name: string, gun: GunId): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = randomCode();
    const existing = await get(gameRef(code, 'meta'));
    if (existing.exists()) continue;
    try {
      await set(gameRef(code, 'meta'), { host: uid, state: 'lobby', createdAt: serverTimestamp(), rules: DEFAULT_RULES });
    } catch {
      continue; // someone took the code between the check and the write
    }
    await update(gameRef(code), { [`players/${uid}`]: newPlayer(name, DEFAULT_RULES, 0, gun), 'slots/0': uid });
    return code;
  }
  throw new Error('Could not create a game. Check your connection and try again.');
}

export async function readMeta(code: string): Promise<Meta | null> {
  const s = await get(gameRef(code, 'meta'));
  return s.exists() ? (s.val() as Meta) : null;
}

export async function joinGame(code: string, uid: string, name: string, gun: GunId): Promise<void> {
  const meta = await readMeta(code);
  if (!meta) throw new Error(`No game with code ${code}.`);
  if (meta.state !== 'lobby') throw new Error('That game has already started. Ask the host to start a new round.');
  const seats = ((await get(gameRef(code, 'slots'))).val() ?? {}) as Record<string, string>;
  const seat = Array.from({ length: SEATS }, (_, i) => i).find((i) => !seats[i]);
  if (seat === undefined) throw new Error('This game already has 2 players.');
  try {
    await update(gameRef(code), { [`players/${uid}`]: newPlayer(name, meta.rules, seat, gun), [`slots/${seat}`]: uid });
  } catch {
    throw new Error('Could not join. Someone may have taken the last spot; try again.');
  }
}

export async function renamePlayer(code: string, uid: string, name: string) {
  await set(gameRef(code, `players/${uid}/name`), cleanName(name));
}

/** Your gun for the next round. The database refuses it while a game is live. */
export async function setGun(code: string, uid: string, gun: GunId) {
  await set(gameRef(code, `players/${uid}/gun`), gunDoc(gun));
}

export async function setRules(code: string, rules: Partial<Pick<GameRules, 'respawnMs' | 'durationMs' | 'killLimit'>>) {
  const changes: Record<string, number> = {};
  for (const [k, v] of Object.entries(rules)) changes[`rules/${k}`] = v as number;
  await update(gameRef(code, 'meta'), changes);
}

/** A match, Rounds or Quick Draw. Each starts from its own settings. */
export async function setMode(code: string, mode: GameMode) {
  await update(gameRef(code, 'meta'), Object.fromEntries(Object.entries(RULES_FOR[mode]).map(([k, v]) => [`rules/${k}`, v])));
}

export async function startGame(code: string, rules: GameRules) {
  // A duel has its own count before every round.
  const startAt = Math.round(serverNow() + (isDuel(rules) ? DUEL.startMs : COUNTDOWN_MS));
  await update(gameRef(code, 'meta'), { state: 'live', startAt, endAt: startAt + rules.durationMs });
}

export async function endGame(code: string) {
  await set(gameRef(code, 'meta/state'), 'ended');
}

/**
 * Host only, after a game: clears shots, flashbangs, kill cams and rounds, and gives everyone full
 * health. The kills stay: a clip can still be posted after the next match has started.
 */
export async function playAgain(code: string, players: Players, rules: GameRules) {
  const changes: Record<string, unknown> = { 'meta/state': 'lobby', shots: null, flashes: null, killcams: null, duel: null, next: null };
  for (const [uid, p] of Object.entries(players)) {
    changes[`players/${uid}/life`] = freshLife(rules, p.life?.seq ?? 0);
    changes[`players/${uid}/fired`] = 0;
  }
  await update(gameRef(code), changes);
}

/** When the kill photos are deleted, after a game ends (ms). */
const PHOTOS_GO_MS = [1500, 5000];

/**
 * Host only, as a game ends: deletes the kill photos. The loser gets a moment to see the last one,
 * and the second time is for one that was still on its way. If the host's phone closes or drops
 * before that, the server deletes them.
 */
export async function clearKillcams(code: string) {
  const photos = gameRef(code, 'killcams'), dropped = onDisconnect(photos);
  dropped.remove().catch(() => {});
  let past = 0;
  for (const ms of PHOTOS_GO_MS) {
    await new Promise((r) => setTimeout(r, ms - past));
    past = ms;
    await set(photos, null);
  }
  await dropped.cancel();
}

export interface HitRequest {
  target: string;
  /** Estimated distance, or null when the person was cut off by the frame edge. */
  distanceM: number | null;
  /** On the head: double damage. */
  head?: boolean;
  /** In a duel: which round, and how long after DRAW you fired (ms). One hit wins it. */
  duel?: { round: number; drawMs: number } | null;
}

export type HitResult =
  | { ok: true; shotId: string; kill: boolean }
  | { ok: false; reason: 'down' | 'protected' | 'rejected' };

function hitChanges(me: string, req: HitRequest, life: Life, gun: GunDoc, shotId: string) {
  const { duel } = req;
  const next = lifeAfterHit(life, duel ? life.hp : shotDamage(gun, !!req.head), shotId, Date.now());
  // 0 means unknown; the HUD leaves it out.
  const dist = req.distanceM === null ? 0 : Math.max(0, Math.min(200, Math.round(req.distanceM * 10) / 10)) || 0;
  return {
    next,
    changes: {
      [`shots/${shotId}`]: { by: me, target: req.target, via: 'ai', gun: gun.id, dist, at: serverTimestamp(), kill: !next.alive, ...(req.head ? { head: true } : {}), ...(duel ? { round: duel.round, draw: Math.max(0, Math.round(duel.drawMs)) } : {}) },
      ...(duel ? { [`duel/${duel.round}/shot`]: shotId } : {}),
      ...(next.alive ? {} : killRecord(me, req.target, shotId)),
      [`players/${req.target}/life`]: { ...next, diedAt: next.alive ? 0 : serverTimestamp() },
      [`players/${me}/lastShotAt`]: serverTimestamp(),
    },
  };
}

/** Kept with every kill, so the server can tell a clip of it is real (functions/src/post.ts). */
function killRecord(me: string, target: string, shotId: string) {
  return { [`kills/${shotId}`]: { by: me, target, at: serverTimestamp() } };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface HitSender {
  send: (req: HitRequest, known: Life, rules: GameRules, gun: GunDoc) => Promise<HitResult>;
  /** Whether your hits so far have already put them down, before the screen knows it. */
  finished: (known: Life) => boolean;
}

/**
 * Sends your hits, in order. Each hit is built on the target's life after your previous one,
 * so an automatic gun can have several in flight without waiting for each to come back; they
 * are spaced by your gun's cooldown so the database accepts every one. If a hit is refused
 * (the target respawned, or a stale state), this re-reads the target once and retries.
 */
export function hitSender(code: string, me: string): HitSender {
  let pending: Life | null = null;
  let lastSent = -Infinity;
  /** Damage of the hits still waiting to be sent. */
  let waiting = 0;
  const latest = (known: Life) => (pending && pending.seq >= known.seq ? pending : known);
  const finished = (known: Life) => latest(known).hp <= waiting;
  const send: HitSender['send'] = async (req, known, rules, gun) => {
    const damage = shotDamage(gun, !!req.head);
    waiting += damage;
    for (let wait = lastSent + gun.cooldownMs + 30 - performance.now(); wait > 0; wait = lastSent + gun.cooldownMs + 30 - performance.now()) {
      await sleep(wait);
    }
    waiting -= damage;
    let life = latest(known);
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!life.alive) return { ok: false, reason: 'down' };
      if (life.spawnAt > 0 && serverNow() < life.spawnAt + rules.protectMs) return { ok: false, reason: 'protected' };
      const shotId = push(gameRef(code, 'shots')).key!;
      const { next, changes } = hitChanges(me, req, life, gun, shotId);
      pending = next;
      lastSent = performance.now();
      try {
        await update(gameRef(code), changes);
        return { ok: true, shotId, kill: !next.alive };
      } catch {
        pending = null;
        const fresh = await get(gameRef(code, `players/${req.target}/life`));
        if (!fresh.exists()) return { ok: false, reason: 'rejected' };
        const now = fresh.val() as Life;
        // Same state as before: refused for another reason (cooldown, game just ended).
        if (now.seq === life.seq) return { ok: false, reason: 'rejected' };
        life = now;
      }
    }
    return { ok: false, reason: life.alive ? 'rejected' : 'down' };
  };
  return { send, finished };
}

/**
 * Uses your flashbang. If it caught the other player, records it (their screen goes white) and
 * starts your recharge in the same write; a miss only starts the recharge. Returns whether the
 * database accepted the catch: it refuses one at a downed or protected player, or too soon.
 */
export async function sendFlash(code: string, me: string, caught: { target: string; distanceM: number | null } | null): Promise<boolean> {
  const stamp = { [`players/${me}/lastFlashAt`]: serverTimestamp() };
  if (caught) {
    const id = push(gameRef(code, 'flashes')).key!;
    const dist = caught.distanceM === null ? 0 : Math.max(0, Math.min(FLASH.rangeM, Math.round(caught.distanceM * 10) / 10)) || 0;
    try {
      await update(gameRef(code), { ...stamp, [`flashes/${id}`]: { by: me, target: caught.target, dist, at: serverTimestamp() } });
      return true;
    } catch {
      // Refused (they went down or respawned a moment ago): the throw still used the flashbang.
    }
  }
  await update(gameRef(code), stamp).catch(() => {});
  return false;
}

/** Throws your grenade: stamps the throw, which the other phone hears. Returns the server's time for it. */
export async function throwGrenade(code: string, me: string): Promise<number> {
  const r = gameRef(code, `players/${me}/lastGrenadeAt`);
  await set(r, serverTimestamp());
  return (await get(r)).val() as number;
}

/**
 * Your grenade (thrown at `thrownAt`, the server's time) caught the other player. Damage by
 * the distance sent, so it always matches what the database works out. Retries once on stale
 * health, like a shot.
 */
export async function sendGrenadeHit(code: string, me: string, req: HitRequest, known: Life, thrownAt: number, rules: GameRules): Promise<HitResult> {
  const dist = req.distanceM === null ? 0 : Math.max(0, Math.round(req.distanceM * 10) / 10);
  const damage = grenadeDamage(dist || null);
  if (damage === null) return { ok: false, reason: 'rejected' };
  let life = known;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!life.alive) return { ok: false, reason: 'down' };
    if (life.spawnAt > 0 && serverNow() < life.spawnAt + rules.protectMs) return { ok: false, reason: 'protected' };
    const shotId = push(gameRef(code, 'shots')).key!;
    const next = lifeAfterHit(life, damage, shotId, Date.now());
    try {
      await update(gameRef(code), {
        [`shots/${shotId}`]: { by: me, target: req.target, via: 'grenade', gun: 'grenade', dist, at: serverTimestamp(), kill: !next.alive },
        [`players/${req.target}/life`]: { ...next, diedAt: next.alive ? 0 : serverTimestamp() },
        [`players/${me}/grenadeHitOf`]: thrownAt,
        ...(next.alive ? {} : killRecord(me, req.target, shotId)),
      });
      return { ok: true, shotId, kill: !next.alive };
    } catch {
      const fresh = await get(gameRef(code, `players/${req.target}/life`));
      if (!fresh.exists() || (fresh.val() as Life).seq === life.seq) return { ok: false, reason: 'rejected' };
      life = fresh.val() as Life;
    }
  }
  return { ok: false, reason: life.alive ? 'rejected' : 'down' };
}

/** Sets this phone's clock by the server's, so DRAW comes at the same moment on both. */
export async function syncClock(code: string, me: string) {
  const r = gameRef(code, `players/${me}/clock`);
  await measureClock(async () => {
    await set(r, serverTimestamp());
    return (await get(r)).val() as number;
  });
}

/** You're back to back and ready for a duel's round. */
export async function setReady(code: string, me: string, round: number) {
  await set(gameRef(code, `duel/${round}/ready/${me}`), true);
}

/** Host only, once both are ready: when the walk starts and when it's DRAW, for both phones. */
export async function startRound(code: string, round: number) {
  await update(gameRef(code, `duel/${round}`), timesFor(serverNow(), Math.random()));
}

/** You fired before DRAW, so the round goes to the other player. */
export async function falseStart(code: string, me: string, round: number) {
  await set(gameRef(code, `duel/${round}/foul`), me);
}

export async function countTrigger(code: string, me: string) {
  await set(gameRef(code, `players/${me}/fired`), increment(1));
}

export async function respawn(code: string, me: string, life: Life, rules: GameRules) {
  await set(gameRef(code, `players/${me}/life`), {
    hp: rules.hp, alive: true, seq: life.seq + 1, shot: '', diedAt: 0, spawnAt: serverTimestamp(),
  });
}

/** You're done with the break after this kill. Once both are, the next round doesn't wait for the rest of it. */
export async function setOnward(code: string, me: string, shotId: string) {
  await set(gameRef(code, `next/${shotId}/${me}`), serverTimestamp());
}

/**
 * The break is over: both players are back with full health, in one write. Both phones send it, so
 * it doesn't hang on one of them. The first one counts, and the database refuses the other.
 */
export async function startNextRound(code: string, players: Players, rules: GameRules) {
  const seated = Object.entries(players).filter(([, p]) => p.slot >= 0);
  await update(gameRef(code), Object.fromEntries(seated.map(([uid, p]) => [`players/${uid}/life`, { ...freshLife(rules, p.life.seq), spawnAt: serverTimestamp() }])));
}

export async function sendKillcam(code: string, shotId: string, me: string, target: string, jpg: string) {
  await set(gameRef(code, `killcams/${shotId}`), { by: me, target, jpg });
}

export function watchKillcam(code: string, shotId: string, cb: (jpg: string | null) => void): () => void {
  return onValue(gameRef(code, `killcams/${shotId}`), (s) => cb(s.exists() ? (s.val().jpg as string) : null), () => cb(null));
}

/** Marks the player online while connected, offline when the tab closes or drops. */
export function keepPresence(code: string, me: string): () => void {
  const onlineRef = gameRef(code, `players/${me}/online`);
  return onValue(ref(database(), '.info/connected'), (s) => {
    if (s.val() !== true) return;
    onDisconnect(onlineRef).set(false).then(() => set(onlineRef, true)).catch(() => {});
  });
}
