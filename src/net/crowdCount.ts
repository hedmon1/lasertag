// The numbers on the home page, and how they read.
import { short } from '../clips/text.ts';

/** An open page says it's there every 10 minutes. One that hasn't for this long is gone, even if the server never saw it leave (ms). */
export const GONE_MS = 25 * 60_000;

/** How many of the open pages are really there. */
export const onlineNow = (stamps: Record<string, number> | null, now: number): number => Object.values(stamps ?? {}).filter((at) => now - at < GONE_MS).length;

/** Short from ten thousand up ("12k"), so all three fit beside each other on a phone. */
const count = (n: number) => (n < 10_000 ? n.toLocaleString('en-US') : short(n));
export const playedText = (n: number) => `${count(n)} ${n === 1 ? 'player' : 'players'}`;
export const gamesText = (n: number) => `${count(n)} ${n === 1 ? 'game' : 'games'}`;
export const onlineText = (n: number) => `${count(n)} online`;
