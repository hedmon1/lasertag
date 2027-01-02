// The numbers on the home page, and how they read.

/** An open page says it's there every 10 minutes. One that hasn't for this long is gone, even if the server never saw it leave (ms). */
export const GONE_MS = 25 * 60_000;

/** How many of the open pages are really there. */
export const onlineNow = (stamps: Record<string, number> | null, now: number): number => Object.values(stamps ?? {}).filter((at) => now - at < GONE_MS).length;

const count = (n: number) => n.toLocaleString('en-US');
export const playedText = (n: number) => `${count(n)} played`;
export const onlineText = (n: number) => `${count(n)} online`;
