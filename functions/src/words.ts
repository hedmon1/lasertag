// The word filter for captions, comments and names. The list is the obscenity library's, with
// what it misses added. It can't catch everything: that's what reports are for.
import { DataSet, RegExpMatcher, englishDataset, englishRecommendedTransformers, parseRawPattern } from 'obscenity';
import { cleanLine } from '../../src/game/captions.ts';
import { Refused } from './refused.ts';

// `|` is the edge of a word. Slurs, threats and what children shouldn't be asked for. Doubled
// letters are read as one ("off" is "of").
const MORE = [
  'nazi', 'hitler', '|heil|', 'white power', 'wetback', '|coon|', '|coons|', '|spic|', '|spics|', '|gook|', '|gooks|', '|beaner', '|paki|', '|pakis|',
  '|kys|', 'kill yourself', 'kill urself', 'kill your self', 'hang yourself', 'end your life',
  '|pedo', 'paedo', '|nudes|', '|jerking of|', '|hoe|', '|hoes|', 'motherf', '|stfu|', '|wtf|', '|milf|',
];
const FINE = ['cockpit', 'pedometer', 'dickson', 'dickens', 'pussycat', 'hancock', 'peacock', 'shuttlecock', 'kick ass', 'kickass', 'badass'];

const data = new DataSet<{ originalWord: string }>().addAll(englishDataset);
for (const word of MORE) data.addPhrase((p) => p.setMetadata({ originalWord: word }).addPattern(parseRawPattern(word)));
data.addPhrase((p) => FINE.reduce((q, term) => q.addWhitelistedTerm(term), p.setMetadata({ originalWord: '' })));
const matcher = new RegExpMatcher({ ...data.build(), ...englishRecommendedTransformers });

/** Letters spelled out with gaps ("b a d", "b.a.d") are put back together. */
const joined = (text: string) => text.replace(/(?<![\p{L}\p{N}])[\p{L}\p{N}](?:[^\p{L}\p{N}]{1,2}[\p{L}\p{N}](?![\p{L}\p{N}])){2,}/gu, (run) => run.replace(/[^\p{L}\p{N}]/gu, ''));

export function hasBadWord(text: string): boolean {
  const plain = text.normalize('NFKC');
  // A 9 for a g is the one swap the library doesn't know.
  return [plain, joined(plain), joined(plain).replace(/(?<=\p{L})9+|9+(?=\p{L})/gu, (n) => 'g'.repeat(n.length))].some((t) => matcher.hasMatch(t));
}

const ENDINGS = 'com|net|org|io|gg|co|app|me|tv|xyz|dev|info|biz|link|site|online|shop|live|ly|ee|sh|be|us|uk|ca|au|de|fr|in|ru|cn|to|cc|ws|ai|fm|gl|page|store|club|fun|top|vip|chat';
// With a gap around the dot only the three best known count: "Nice. Me too" isn't a link.
const LINK = new RegExp(String.raw`https?:|www\.|[\p{L}\p{N}-]\.(?:${ENDINGS})(?![\p{L}\p{N}])|[\p{L}\p{N}-]{2,}\s?(?:\.|\(dot\)|\[dot\]|\sdot\s)\s?(?:com|net|org)(?![\p{L}\p{N}])`, 'iu');
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/u;
const PHONE = /(?:\d[\s().-]*){9,}/;

/** Links, email addresses and phone numbers. */
export function hasContact(text: string): boolean {
  const plain = text.normalize('NFKC');
  return LINK.test(plain) || EMAIL.test(plain) || PHONE.test(plain);
}

/** Cleans what someone wrote, or refuses it. `what` is how the refusal names it: "caption". */
export function checkWords(text: unknown, max: number, what: string): string {
  const line = cleanLine(typeof text === 'string' ? text : '', max);
  if (hasBadWord(line)) throw new Refused('invalid-argument', `That ${what} has a word that isn't allowed here. Change it and try again.`);
  if (hasContact(line)) throw new Refused('invalid-argument', `Links, emails and phone numbers aren't allowed in a ${what}.`);
  return line;
}

/** Names that would pass for the people who run the page. */
const RESERVED = /^(?:the\s*)?(?:admin(?:istrator)?|mod(?:erator)?|owner|official|support|staff|laser\s*tag)(?:\s*team)?\d*$/i;

export function checkNickname(text: unknown, min: number, max: number): string {
  const name = checkWords(text, max, 'nickname');
  if ([...name].length < min || !/[\p{L}\p{N}]/u.test(name)) throw new Refused('invalid-argument', `Use a nickname of ${min} to ${max} letters.`);
  if (RESERVED.test(name.normalize('NFKC'))) throw new Refused('invalid-argument', "That nickname can't be used. Try another one.");
  return name;
}
