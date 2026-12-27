// The word filter: what the game writes itself always passes, and what shouldn't be there doesn't.
import { describe, expect, it } from 'vitest';
import { captionsFor, duelCaptions, type CaptionFacts } from '../../src/game/captions.ts';
import { GUNS } from '../../src/game/guns.ts';
import { checkNickname, checkWords, hasBadWord, hasContact } from '../../functions/src/words.ts';

const facts: CaptionFacts = { via: 'gun', head: false, distanceM: null, aliveS: 60, fired: null, hits: 0, threw: false, hp: 100, streak: 1, first: false, payback: false, flashed: false };

/** Every caption the game can come up with. */
function* gameCaptions() {
  for (let i = 1; i <= 60; i++) {
    yield* captionsFor({ ...facts, distanceM: i });
    yield* captionsFor({ ...facts, aliveS: i });
    yield* captionsFor({ ...facts, fired: i });
    yield* captionsFor({ ...facts, hp: i });
    yield* captionsFor({ ...facts, streak: i });
    yield* duelCaptions({ head: i % 2 === 0, distanceM: i, fired: i % 3, payback: i % 5 === 0 }, i * 25);
  }
  for (const over of [{ flashed: true }, { fired: 0 }, { payback: true }, { via: 'grenade' as const }, { head: true }, { distanceM: 1 }, { first: true }]) yield* captionsFor({ ...facts, ...over });
}

describe('words', () => {
  it('lets every caption and gun name of the game through', () => {
    const all = new Set([...gameCaptions(), ...GUNS.map((g) => g.name)]);
    expect(all.size).toBeGreaterThan(150);
    expect([...all].filter((t) => hasBadWord(t) || hasContact(t))).toEqual([]);
  });

  it('lets ordinary words through, also ones with a bad word inside', () => {
    const fine = [
      'Shot in the dark', 'Assassin mode', 'Class act', 'Scunthorpe United', 'Grape soda', 'Hello Dickson', 'Analysis', 'cockpit', 'Essex', 'therapist', 'raccoon', 'Titan', 'peacock', 'Cumberland',
      'pussycat', 'Niger', 'he shot it', 'You got smoked', 'Kill of the day', 'You killed me', 'I will kill you next round', 'shoe', 'cocoon', 'spice', 'a b c d', 'I a m', 'Tokyo', 'phoenix', 'pedometer', 'torpedo',
      'gg', 'ez', 'lol 😂', '你好', 'Müller', 'Zoë', "O'Brien", 'J.J.', 'Mr. T', 'So close. In the end', 'Nice. Me too', '3.5 m', 'close one. gg', '10/10', '1 2 3 4 5', 'wow... to be fair', 'hang on', 'snails', 'Sussex', 'basement', 'kick ass',
    ];
    expect(fine.filter((t) => hasBadWord(t))).toEqual([]);
    expect(fine.filter((t) => hasContact(t))).toEqual([]);
  });

  it('catches bad words, also spelled around the filter', () => {
    const bad = [
      'fuck you', 'f u c k', 'f.u.c.k', 'fuuuuck', 'sh1t', 'bullshit', 'n1gger', 'nigga', 'n i g g e r', 'ni99er', 'faggot', 'retard', 'kys', 'KYS bro', 'kill yourself', 'go kill urself', 'cunt', 'b!tch', 'whore', 'rape', 'pussy', 'dick', 'penis', 'porn',
      'nazi', 'heil hitler', 'tranny', 'chink', 'kike', 'wetback', 'coon', 'slut', 'pedo', 'fück', 'ｆｕｃｋ', 'send nudes', 'white power', 'paki', 'beaner', 'gook', 'spic', 'hoe', 'jerking off', 'motherf', 'stfu', 'a55hole',
    ];
    expect(bad.filter((t) => !hasBadWord(t))).toEqual([]);
  });

  it('catches links, emails and phone numbers', () => {
    const contact = ['https://x.y', 'www.site', 'find me on mysite.com', 'MYSITE . COM', 'mysite dot com', 'discord.gg/abc', 't.me/abc', 'linktr.ee/bob', 'me@mail.com', 'call 416 555 0199', '+1 (416) 555-0199', 'youtu.be/abc'];
    expect(contact.filter((t) => !hasContact(t))).toEqual([]);
  });

  it('cleans what it lets through, and says plainly why it refuses', () => {
    expect(checkWords('  Got\nyou\u202e  ', 40, 'caption')).toBe('Got you');
    expect(checkWords(undefined, 40, 'caption')).toBe('');
    expect(checkWords('x'.repeat(100), 40, 'caption')).toHaveLength(40);
    expect(() => checkWords('fuck', 40, 'caption')).toThrow("That caption has a word that isn't allowed here");
    expect(() => checkWords('see mysite.com', 40, 'comment')).toThrow("aren't allowed in a comment");
  });

  it('refuses nicknames that are empty, bad or look official', () => {
    expect(checkNickname(' Ann ', 2, 16)).toBe('Ann');
    expect(checkNickname('Адам', 2, 16)).toBe('Адам');
    for (const name of ['', 'A', '..', '😂😂', 'Admin', 'moderator', 'LaserTag', 'Laser Tag Team', 'The Owner', 'shithead', 42]) expect(() => checkNickname(name, 2, 16), String(name)).toThrow();
  });
});
