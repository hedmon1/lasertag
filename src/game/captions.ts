// Captions for clips and stickers, picked from what really happened. Each one is only offered when
// it's true. Pure, so it's unit tested.
import { drawTime } from './duel.ts';
import { FLASH_TOTAL_MS } from './flash.ts';
import type { ShotRecord } from './score.ts';

export const CAPTION_MAX = 40;

/** What there is to say about a kill. */
export interface CaptionFacts {
  via: 'gun' | 'grenade';
  head: boolean;
  distanceM: number | null;
  /** How long they had been alive (s). */
  aliveS: number;
  /** How often they fired in that time, and how often they hit you. Null: this phone missed part of it. */
  fired: number | null;
  hits: number;
  /** They threw something in that time. */
  threw: boolean;
  /** Your health when you got them. */
  hp: number;
  /** Your kills in a row, with this one. */
  streak: number;
  /** Nobody had a kill yet. */
  first: boolean;
  /** They were the last to get a kill: on you. */
  payback: boolean;
  /** Your flashbang still had them. */
  flashed: boolean;
}

const seconds = (n: number) => `${n} second${n === 1 ? '' : 's'}`;

/** Three to choose from, the best one first. */
export function captionsFor(f: CaptionFacts): string[] {
  const list: [worth: number, text: string][] = [[3, 'Caught on camera'], [2, 'Better luck next time'], [1, 'No hard feelings']];
  const s = Math.max(1, Math.round(f.aliveS)), m = f.distanceM === null ? null : Math.max(1, Math.round(f.distanceM));
  if (f.fired !== null && f.fired >= 6 && f.hits === 0) list.push([90 + Math.min(f.fired, 30) / 10, `Fired ${f.fired} times, hit nothing`]);
  if (m !== null && m >= 10) list.push([m >= 20 ? 91 : 76, `Got you from ${m} m`]);
  if (s <= 15) list.push([s <= 6 ? 88 : 72, `Lasted ${seconds(s)}`]);
  if (f.flashed) list.push([86, 'Never saw it coming']);
  if (f.hp > 0 && f.hp <= 20) list.push([84, `I had ${f.hp} HP left`]);
  // Someone who only just came back hadn't had the chance.
  if (f.fired === 0 && !f.threw && f.aliveS >= 5) list.push([80, 'Never fired back']);
  if (f.streak >= 3) list.push([70 + Math.min(f.streak, 9), `${f.streak} in a row`]);
  if (f.payback) list.push([66, 'Payback']);
  if (f.via === 'grenade') list.push([64, 'Should have moved']);
  if (f.head) list.push([62, 'Should have ducked']);
  if (f.via === 'gun' && m !== null && m <= 2) list.push([60, 'Point blank']);
  if (f.first) list.push([58, 'First kill of the match']);
  return list.sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, text]) => text);
}

/** The same for a duel. `drawMs`: how long after DRAW you fired. `fired`: their shots in that round. */
export function duelCaptions(f: Pick<CaptionFacts, 'head' | 'distanceM' | 'fired' | 'payback'>, drawMs: number): string[] {
  const list: [worth: number, text: string][] = [[60, 'Too slow on the draw'], [2, 'Caught on camera'], [1, 'No hard feelings']];
  const m = f.distanceM === null ? null : Math.max(1, Math.round(f.distanceM));
  if (drawMs < 1500) list.push([90, `${drawTime(drawMs)} after DRAW`]);
  if (f.fired === 0) list.push([80, 'Never got a shot off']);
  else if (f.fired !== null) list.push([78, 'Took a shot and missed']);
  if (m !== null && m >= 10) list.push([76, `Got you from ${m} m`]);
  if (f.payback) list.push([66, 'Payback']);
  if (f.head) list.push([62, 'Should have ducked']);
  return list.sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, text]) => text);
}

/** The match around a kill, from the phone that got it. Times are the server's. */
export interface KillMoment extends Pick<CaptionFacts, 'via' | 'head' | 'distanceM' | 'hp'> {
  me: string;
  target: string;
  shotId: string;
  now: number;
  startAt: number;
  shots: ShotRecord[];
  flashes: { by: string; target: string; at: number }[];
  /** The other player, and how often they had fired when this life of theirs began. */
  them: { life: { spawnAt: number }; fired: number; lastFlashAt?: number; lastGrenadeAt?: number };
  firedBefore: number | null;
}

export function factsOf(k: KillMoment): CaptionFacts {
  const since = Math.max(k.them.life.spawnAt, k.startAt);
  // The kill itself may or may not be in the list yet.
  const kills = k.shots.filter((s) => s.kill && s.id !== k.shotId).sort((a, b) => b.at - a.at);
  const lost = kills.findIndex((s) => s.target === k.me);
  return {
    via: k.via,
    head: k.head,
    distanceM: k.distanceM,
    hp: k.hp,
    aliveS: Math.max(0, k.now - since) / 1000,
    fired: k.firedBefore === null ? null : Math.max(0, k.them.fired - k.firedBefore),
    hits: k.shots.filter((s) => s.by === k.target && s.target === k.me && s.at >= since).length,
    threw: Math.max(k.them.lastFlashAt ?? 0, k.them.lastGrenadeAt ?? 0) >= since,
    streak: 1 + (lost < 0 ? kills : kills.slice(0, lost)).filter((s) => s.by === k.me).length,
    first: kills.length === 0,
    payback: kills[0]?.by === k.target && kills[0].target === k.me,
    flashed: k.flashes.some((f) => f.by === k.me && f.target === k.target && k.now - f.at < FLASH_TOTAL_MS * 0.75),
  };
}

/** Someone's own words, fit to print: one line, no control or direction marks, not too long. */
export function cleanLine(text: string, max: number): string {
  return [...text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => (c === '\u200d' ? c : ' ')).replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim();
}

export const cleanCaption = (text: string): string => cleanLine(text, CAPTION_MAX);
