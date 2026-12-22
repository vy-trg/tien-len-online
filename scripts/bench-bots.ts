// Strength benchmark: seeded 4-bot games for each pairing, printing the 1st-place rate per level.
// Run with: npm run bench:bots
import type { Difficulty } from "../server/src/game/events";
import { playBotGame } from "../server/src/game/bots/simulate";

const GAMES = 500;
const PAIRINGS: [Difficulty, Difficulty][] = [
  ["hard", "easy"],
  ["medium", "easy"],
  ["hard", "medium"],
  ["medium", "hard"],
];

const pct = (n: number) => `${((n / GAMES) * 100).toFixed(1)}%`;

console.log(
  `| Pairing | ${GAMES} games | 1st place: strong bot | 1st place: each weak bot (avg) |`,
);
console.log("| --- | --- | --- | --- |");
for (const [strong, weak] of PAIRINGS) {
  let strongWins = 0;
  for (let game = 0; game < GAMES; game++) {
    // Rotate the strong bot's seat so no seat has an edge.
    const seat = game % 4;
    const levels = [0, 1, 2, 3].map((s) => (s === seat ? strong : weak));
    if (playBotGame(levels, 1 + game)[0] === seat) strongWins++;
  }
  const weakEach = (GAMES - strongWins) / 3;
  console.log(
    `| ${strong} vs 3 ${weak} | seeds 1-${GAMES} | ${pct(strongWins)} | ${pct(weakEach)} |`,
  );
}
