// What's kept of a kill, to make its clip from after the match.
import { drawTime } from '../game/duel.ts';
import { gun as gunById, type GunId } from '../game/guns.ts';
import type { AimLock } from '../game/personHit.ts';
import type { SoundName } from '../ui/sound.ts';
import type { GunEvent } from '../ui/viewmodel/pose.ts';
import type { Shown } from './ring.ts';
import type { Portrait } from './portrait.ts';
import { matchTimeAt, type Area, type Timeline } from './timeline.ts';

/** Compressed video, and how to open it. */
export interface Footage {
  config: VideoDecoderConfig;
  chunks: Shown<EncodedVideoChunk>[];
}

export interface KillFacts {
  /** The shot's id in the database. */
  id: string;
  /** Which round it was in (roundKey). */
  round: string;
  /** When the shot was fired, or the grenade went off (performance.now()). */
  at: number;
  /** The same by the phone's clock (Date.now()): a saved kill outlives the page. */
  when: number;
  /** The players' names. */
  by: string;
  target: string;
  via: 'gun' | 'grenade';
  gun: GunId;
  head: boolean;
  distanceM: number | null;
  /** In a duel: how long after DRAW it was fired (ms). */
  drawMs?: number;
  /** Where the target was in the clip's picture. */
  area: Area;
  /** Captions to choose from, the best one first (captions.ts). */
  captions: string[];
  /** The kill cam photo: shown until the clip is made, or in its place. */
  photo: string | null;
}

export interface Kill extends KillFacts {
  /** Null on a phone that can't record. */
  footage: Footage | null;
  /** The close-up a sticker is cut from. */
  portrait: Portrait | null;
  /** Everything that was drawn or heard over the camera, by time. */
  gunEvents: GunEvent[];
  hits: { at: number; head: boolean }[];
  aims: { at: number; lock: AimLock }[];
  sounds: { at: number; name: SoundName }[];
}

/** Tells rounds apart: the game's code and when it started. */
export function roundKey(code: string, startAt: number | undefined): string {
  return `${code}:${startAt ?? 0}`;
}

/**
 * What it was done with and from how far: "Blip headshot, 14 m". In a duel, how fast too, unless
 * the caption beside it says so already.
 */
export function killLine(k: Pick<KillFacts, 'via' | 'gun' | 'head' | 'distanceM' | 'drawMs'>, caption = ''): string {
  const how = k.via === 'grenade' ? 'Grenade' : `${gunById(k.gun).name}${k.head ? ' headshot' : ''}`;
  const far = k.distanceM ? `${Math.max(1, Math.round(k.distanceM))} m` : '';
  const fast = k.drawMs === undefined || caption.includes(drawTime(k.drawMs)) ? '' : `${drawTime(k.drawMs)} after DRAW`;
  return [how, far, fast].filter(Boolean).join(', ');
}

/** The news of a hit takes a moment to arrive in a match. In the clip the shot lands at once. */
export const LANDS_MS = 30;
/** Heard with their hit marker instead of when the news came: slow motion stretches any gap. */
const RETOLD: SoundName[] = ['impact', 'headshot', 'kill'];

/** What is heard and when (ms into the match footage). */
export function soundsFor(kill: Pick<Kill, 'hits' | 'sounds'>, tl: Timeline): [SoundName, number][] {
  const list = kill.sounds.filter((s) => !RETOLD.includes(s.name));
  for (const h of kill.hits) {
    list.push({ at: h.at + LANDS_MS, name: 'impact' });
    if (h.head) list.push({ at: h.at + LANDS_MS, name: 'headshot' });
  }
  const end = matchTimeAt(tl, tl.freezeAt);
  return list
    .filter((s) => s.at >= tl.from && s.at < end)
    .sort((a, b) => a.at - b.at)
    .map((s) => [s.name, s.at - tl.from]);
}
