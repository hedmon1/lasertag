// The clips page's small helpers, and the order of its list.
import { describe, expect, it } from 'vitest';
import { rankOf, weekOf } from '../../src/clips/api.ts';
import { ago, insideAnApp, short } from '../../src/clips/text.ts';

describe('the clips page', () => {
  it('says how long ago in a few letters', () => {
    const now = 1_800_000_000_000, min = 60_000, h = 60 * min, d = 24 * h;
    expect([0, 59_000, min, 59 * min, h, 23 * h, d, 13 * d, 14 * d, 400 * d].map((x) => ago(now - x, now))).toEqual(['now', 'now', '1 min', '59 min', '1 h', '23 h', '1 d', '13 d', '2 w', '57 w']);
    // A phone whose clock is behind.
    expect(ago(now + h, now)).toBe('now');
  });

  it('shortens big numbers', () => {
    expect([0, 999, 1000, 1290, 9999, 10_000, 123_456].map(short)).toEqual(['0', '999', '1.0k', '1.2k', '9.9k', '10k', '123k']);
  });

  it("knows the browsers inside other apps, where Google doesn't sign anyone in", () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
    for (const inside of [`${iphone} Mobile/15E148 Instagram 350.0`, `${iphone} Mobile/21A musical_ly_30 BytedanceWebview`, `${iphone} [FBAN/FBIOS;FBAV/400]`, `${iphone} Snapchat/12`, 'Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 Chrome/130 Mobile']) expect(insideAnApp(inside), inside).toBe(true);
    for (const fine of [`${iphone} Version/26.1 Mobile/15E148 Safari/604.1`, `${iphone} CriOS/130 Mobile/15E148 Safari/604.1`, 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36']) expect(insideAnApp(fine), fine).toBe(false);
  });

  it('sorts by week, then by upvotes', () => {
    const monday = Date.UTC(2026, 11, 21);
    expect(weekOf(monday)).toBe(weekOf(monday - 1) + 1);
    expect([rankOf(monday, 0), rankOf(monday - 1, 5000), rankOf(monday, 12)].sort((a, b) => b - a)).toEqual([rankOf(monday, 12), rankOf(monday, 0), rankOf(monday - 1, 5000)]);
  });
});
