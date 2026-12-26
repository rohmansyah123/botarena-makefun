// Round-robin leaderboard and bot version comparison, both driven by the
// real duel engine (duel-engine.js) — no stored or hard-coded results.

import { runDuel } from './duel-engine.js';

export const LEAGUE_SEEDS = ['league-1', 'league-2', 'league-3', 'league-4', 'league-5',
  'league-6', 'league-7', 'league-8', 'league-9', 'league-10'];

/**
 * Round-robin of all built-in bots: every pair duels on every league seed.
 * Each duel already plays the order sequence twice with the seats swapped,
 * so both seat orders are covered in every pairing. League points: 3 per
 * duel win, 1 per draw. Returns ranked rows plus the pair matrix.
 */
export function runRoundRobinLeaderboard(bots, seeds = LEAGUE_SEEDS) {
  const rows = new Map(bots.map((bot) => [bot.id, {
    bot, wins: 0, draws: 0, losses: 0, points: 0, scoreSum: 0, duels: 0,
  }]));
  const matrix = new Map(); // "idA|idB" -> { winsA, draws, winsB } from A's side
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      const a = bots[i], b = bots[j];
      const cell = { winsA: 0, draws: 0, winsB: 0 };
      for (const seed of seeds) {
        const log = runDuel({ seed, botA: a, botB: b });
        const rowA = rows.get(a.id), rowB = rows.get(b.id);
        rowA.duels++; rowB.duels++;
        rowA.scoreSum += log.totalA; rowB.scoreSum += log.totalB;
        if (log.winner === 'A') { rowA.wins++; rowB.losses++; rowA.points += 3; cell.winsA++; }
        else if (log.winner === 'B') { rowB.wins++; rowA.losses++; rowB.points += 3; cell.winsB++; }
        else { rowA.draws++; rowB.draws++; rowA.points++; rowB.points++; cell.draws++; }
      }
      matrix.set(`${a.id}|${b.id}`, cell);
    }
  }
  const ranked = [...rows.values()]
    .map((row) => ({ ...row, avgScore: row.scoreSum / row.duels }))
    .sort((x, y) => y.points - x.points || y.avgScore - x.avgScore || x.bot.name.localeCompare(y.bot.name));
  return { ranked, matrix, seeds, duelsPerPair: seeds.length };
}

export const COMPARE_SEEDS = ['compare-1', 'compare-2', 'compare-3', 'compare-4', 'compare-5'];

/** Outcome of one order from the tested version's point of view. */
function orderOutcomeFor(log, playing, step, versionIsSeatA) {
  const won = step.winnerSeat !== null &&
    ((step.winnerSeat === 'A') === versionIsSeatA);
  return { won, profit: won ? step.profit : 0, winnerSeat: step.winnerSeat,
           bid: versionIsSeatA ? step.bidA : step.bidB };
}

/**
 * Version comparison: version X and version Y each duel the same three
 * opponents on the same seeds. Reports the score difference per opponent
 * and every order where the tested version's result changed between X and Y.
 */
export function compareBotVersions({ versionX, versionY, opponents, seeds = COMPARE_SEEDS }) {
  const perOpponent = [];
  const changedOrders = [];
  let totals = { xScore: 0, yScore: 0, xWins: 0, yWins: 0, drawsX: 0, drawsY: 0, duels: 0 };
  for (const opponent of opponents) {
    const row = { opponent, xScore: 0, yScore: 0, xWins: 0, yWins: 0, drawsX: 0, drawsY: 0 };
    for (const seed of seeds) {
      const logX = runDuel({ seed, botA: versionX, botB: opponent });
      const logY = runDuel({ seed, botA: versionY, botB: opponent });
      row.xScore += logX.totalA; row.yScore += logY.totalA;
      if (logX.winner === 'A') row.xWins++; else if (logX.winner === 'draw') row.drawsX++;
      if (logY.winner === 'A') row.yWins++; else if (logY.winner === 'draw') row.drawsY++;
      // Diff order by order: same seed = same orders, so any change is the
      // version's own doing (its bid, or the capacity it had left).
      for (let p = 0; p < 2; p++) {
        for (let s = 0; s < 30; s++) {
          const stepX = logX.playings[p].steps[s];
          const stepY = logY.playings[p].steps[s];
          const outX = orderOutcomeFor(logX, p, stepX, p === 0);
          const outY = orderOutcomeFor(logY, p, stepY, p === 0);
          if (outX.won !== outY.won || outX.profit !== outY.profit) {
            changedOrders.push({
              opponent: opponent.name, seed, playing: p + 1, orderIndex: s,
              size: stepX.size, ceiling: stepX.ceiling,
              xBid: outX.bid, yBid: outY.bid,
              xProfit: outX.profit, yProfit: outY.profit,
              delta: outY.profit - outX.profit,
            });
          }
        }
      }
    }
    perOpponent.push(row);
    totals.xScore += row.xScore; totals.yScore += row.yScore;
    totals.xWins += row.xWins; totals.yWins += row.yWins;
    totals.drawsX += row.drawsX; totals.drawsY += row.drawsY;
    totals.duels += seeds.length;
  }
  changedOrders.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return { versionX, versionY, opponents, seeds, perOpponent, changedOrders, totals };
}
