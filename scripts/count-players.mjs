// Counts the people who played before the home page had a counter, from the matches in the database.
// Nothing is changed until the last command. Run once, right after the rules with `crowd` are live:
//
//   firebase database:get /games --project prod -o games.json
//   firebase database:get /crowd --project prod -o crowd.json
//   node scripts/count-players.mjs games.json crowd.json > players.json
//   firebase database:update /crowd players.json --project prod
//
// Running it again counts only who is new, so it can't count anyone twice. Delete the files after.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** What to write under `crowd`: the new total, and everyone it adds. */
export function countPlayers(games, crowd = null) {
  const who = {};
  for (const [code, { meta, players }] of Object.entries(games ?? {})) {
    if (!meta?.startAt) continue;
    for (const [uid, p] of Object.entries(players ?? {})) if (p.slot >= 0 && !crowd?.who?.[uid]) who[`who/${uid}`] ??= code;
  }
  const more = Object.keys(who).length;
  return more ? { played: (crowd?.played ?? 0) + more, ...who } : {};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [games, crowd] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')));
  const update = countPlayers(games, crowd);
  console.error(update.played ? `${Object.keys(update).length - 1} new, ${update.played} in all` : 'Nobody new to count');
  console.log(JSON.stringify(update));
}
