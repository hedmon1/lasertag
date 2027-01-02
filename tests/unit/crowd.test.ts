import { describe, expect, it } from 'vitest';
import { GONE_MS, gamesText, onlineNow, onlineText, playedText } from '../../src/net/crowdCount.ts';
// @ts-expect-error: a plain .mjs script, no type declarations
import { countPlayers } from '../../scripts/count-players.mjs';

describe('how many are online', () => {
  const now = 1e12;
  it('counts the pages that said so lately', () => {
    expect(onlineNow({ a: now, b: now - GONE_MS + 1, c: now - GONE_MS, d: now - 9e9 }, now)).toBe(2);
    expect(onlineNow(null, now)).toBe(0);
  });
  it("counts a page whose time is a little ahead of this phone's", () => expect(onlineNow({ a: now + 400 }, now)).toBe(1));
  it('reads well for any number', () => {
    expect([playedText(1), playedText(2), playedText(9999), playedText(12345)]).toEqual(['1 player', '2 players', '9,999 players', '12k players']);
    expect([gamesText(1), gamesText(14), gamesText(1204)]).toEqual(['1 game', '14 games', '1,204 games']);
    expect(onlineText(1204)).toBe('1,204 online');
  });
});

describe('counting the players and games from before there was a count', () => {
  const p = (slot = 0) => ({ slot });
  it('counts each phone and each match that started once', () => {
    const games = {
      AAAA: { meta: { startAt: 5 }, players: { ann: p(), bob: p(1) } },
      BBBB: { meta: { startAt: 9 }, players: { ann: p(), eve: p(1) } },
      CCCC: { meta: { state: 'lobby' }, players: { zed: p() } },
      DDDD: { meta: { startAt: 3 }, players: { ann: p(), sub: p(-1) } },
      EEEE: { meta: { startAt: 3 } },
    };
    expect(countPlayers(games)).toEqual({
      played: 3, 'who/ann': 'AAAA', 'who/bob': 'AAAA', 'who/eve': 'BBBB',
      games: 4, 'counted/AAAA': 5, 'counted/BBBB': 9, 'counted/DDDD': 3, 'counted/EEEE': 3,
    });
  });
  it('adds to the ones already counted', () => {
    const games = { AAAA: { meta: { startAt: 5 }, players: { ann: p(), bob: p(1) } } };
    expect(countPlayers(games, { played: 7, games: 2, who: { ann: 'QQQQ' }, counted: { AAAA: 4 } })).toEqual({ played: 8, 'who/bob': 'AAAA', games: 3, 'counted/AAAA': 5 });
    expect(countPlayers(games, { played: 7, games: 2, who: { ann: 'QQQQ', bob: 'QQQQ' }, counted: { AAAA: 5 } })).toEqual({});
    expect(countPlayers(null)).toEqual({});
  });
});
