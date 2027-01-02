// Counts the people who played, and the games, from before the home page had counters, from the matches
// still in the database.
// Nothing is changed until the last command. Run once, right after the rules with `crowd` are live:
//
//   firebase database:get /games --project prod -o games.json
//   firebase database:get /crowd --project prod -o crowd.json
//   node scripts/count-players.mjs games.json crowd.json > players.json
//   firebase database:update /crowd players.json --project prod
//
// Running it again counts only what is new, so nothing is counted twice. Delete the files after.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** What to write under `crowd`: the new totals, and every player and match they add. */
export function countPlayers(games, crowd = null) {
  const who = {}, counted = {};
  for (const [code, { meta, players }] of Object.entries(games ?? {})) {
    if (!meta?.startAt) continue;
    // Only the last match of each game is known: Play again wrote over the ones before it.
    if (crowd?.counted?.[code] !== meta.startAt) counted[`counted/${code}`] = meta.startAt;
    for (const [uid, p] of Object.entries(players ?? {})) if (p.slot >= 0 && !crowd?.who?.[uid]) who[`who/${uid}`] ??= code;
  }
  const people = Object.keys(who).length, matches = Object.keys(counted).length;
  return {
    ...(people && { played: (crowd?.played ?? 0) + people, ...who }),
    ...(matches && { games: (crowd?.games ?? 0) + matches, ...counted }),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [games, crowd] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')));
  const update = countPlayers(games, crowd);
  const added = (list) => Object.keys(update).filter((k) => k.startsWith(list)).length;
  console.error(`Players: ${added('who/')} new, ${update.played ?? crowd?.played ?? 0} in all. Games: ${added('counted/')} new, ${update.games ?? crowd?.games ?? 0} in all.`);
  console.log(JSON.stringify(update));
}
