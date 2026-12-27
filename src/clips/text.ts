// Small pure helpers of the clips page, unit tested.

/** How long ago: "now", "5 min", "3 h", "2 d", "4 w". */
export function ago(at: number, now = Date.now()): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return 'now';
  if (min < 60) return `${min} min`;
  if (min < 60 * 24) return `${Math.floor(min / 60)} h`;
  const days = Math.floor(min / 60 / 24);
  return days < 14 ? `${days} d` : `${Math.floor(days / 7)} w`;
}

/** 1200 is "1.2k". */
export const short = (n: number): string => (n < 1000 ? String(n) : `${(Math.floor(n / 100) / 10).toFixed(n < 10_000 ? 1 : 0)}k`);

/** Google doesn't allow signing in inside other apps' browsers. */
export function insideAnApp(agent: string): boolean {
  return /Instagram|FBAN|FBAV|FB_IAB|musical_ly|TikTok|BytedanceWebview|Snapchat|\bLine\/|Twitter|Pinterest|LinkedInApp|GSA\/|; wv\)/i.test(agent);
}
