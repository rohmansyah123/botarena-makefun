// BotArena duel engine — the sealed-bid rules, exactly as the brief states them.
//
// A duel is 30 delivery orders (size 1–5 capacity units, price ceiling 8–28).
// Each bot starts each playing with 24 capacity units. On every order both
// bots see the order size, the ceiling and their own remaining capacity, and
// submit one hidden integer bid or pass. A bid is valid only above the bot's
// cost (3 points per capacity unit), not above the ceiling, with enough
// capacity left. The lowest valid bid wins; equal bids go to seat A (the
// fixed seat priority, shown in the app). The winner spends the capacity and
// earns its own bid minus its cost. An order with no valid bid goes to
// nobody. The same order sequence is played twice with the seats swapped,
// capacity reset to 24 for the second playing; the higher total score over
// both playings wins the duel, equal totals are a draw.
//
// Everything here is a pure function of (seed, bot A, bot B): no clock, no
// Math.random, no shared state between runs, so the same seed always
// produces exactly the same duel log and the same log hash.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY_SEAT = 'A'; // fixed: seat A wins equal bids

/** Deterministic 32-bit hash of a string seed (FNV-1a). */
export function hashSeedString(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: a tiny seeded PRNG, identical in every browser and in Node. */
export function seededRandom(seedNumber) {
  let a = seedNumber >>> 0;
  return function nextRandom() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The 30 orders of a duel, generated from the seed alone. */
export function generateOrders(seed) {
  const random = seededRandom(hashSeedString(`botarena:orders:${seed}`));
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    orders.push({
      index: i,
      size: 1 + Math.floor(random() * 5), // 1–5 capacity units
      ceiling: 8 + Math.floor(random() * 21), // pays at most 8–28 points
    });
  }
  return orders;
}

/**
 * Why a bid counts or not. Returns null for a valid bid, else the reason:
 * 'pass' | 'not-integer' | 'at-or-below-cost' | 'above-ceiling' | 'no-capacity'.
 */
export function invalidBidReason(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return 'pass';
  if (!Number.isInteger(bid)) return 'not-integer';
  if (capacityLeft < order.size) return 'no-capacity';
  if (bid <= COST_PER_UNIT * order.size) return 'at-or-below-cost';
  if (bid > order.ceiling) return 'above-ceiling';
  return null;
}

/**
 * The visible state handed to a bot on one order — only what the brief lets
 * it see: the order, its own remaining capacity, and where the duel stands.
 * `random()` is seeded per (duel seed, bot, playing, order), so a bot that
 * uses it stays deterministic and replays identically.
 */
export function visibleStateForBot({ seed, botId, playing, order, capacityLeft, scoreSoFar }) {
  const random = seededRandom(
    hashSeedString(`botarena:bot:${seed}:${botId}:${playing}:${order.index}`),
  );
  return Object.freeze({
    orderIndex: order.index,
    ordersLeft: ORDERS_PER_DUEL - order.index,
    size: order.size,
    ceiling: order.ceiling,
    cost: COST_PER_UNIT * order.size,
    capacityLeft,
    scoreSoFar,
    playing,
    random,
  });
}

/** One playing of the 30 orders: seatBotA sits in seat A (tie priority). */
export function playOnePlaying({ seed, orders, seatBotA, seatBotB, playing }) {
  const seats = [
    { seat: 'A', bot: seatBotA, capacityLeft: START_CAPACITY, score: 0 },
    { seat: 'B', bot: seatBotB, capacityLeft: START_CAPACITY, score: 0 },
  ];
  const steps = [];
  for (const order of orders) {
    const bids = seats.map(({ bot, capacityLeft, score }) => {
      const view = visibleStateForBot({
        seed, botId: bot.id, playing, order, capacityLeft, scoreSoFar: score,
      });
      let bid = null;
      try { bid = bot.bid(view); } catch { bid = null; } // a crashing bot passes
      return bid === undefined ? null : bid;
    });
    const reasons = bids.map((bid, i) => invalidBidReason(bid, order, seats[i].capacityLeft));
    const valid = [0, 1].filter((i) => reasons[i] === null);
    let winnerSeat = null;
    let decidedBy = 'no-valid-bid';
    if (valid.length === 1) {
      winnerSeat = seats[valid[0]].seat;
      decidedBy = 'only-valid-bid';
    } else if (valid.length === 2) {
      if (bids[0] === bids[1]) { winnerSeat = TIE_PRIORITY_SEAT; decidedBy = 'tie-seat-a'; }
      else { winnerSeat = bids[0] < bids[1] ? 'A' : 'B'; decidedBy = 'lowest-bid'; }
    }
    const cost = COST_PER_UNIT * order.size;
    let profit = 0;
    if (winnerSeat) {
      const winner = seats[winnerSeat === 'A' ? 0 : 1];
      profit = bids[winnerSeat === 'A' ? 0 : 1] - cost;
      winner.capacityLeft -= order.size;
      winner.score += profit;
    }
    steps.push({
      playing,
      orderIndex: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost,
      bidA: bids[0], bidB: bids[1],
      invalidA: reasons[0], invalidB: reasons[1],
      winnerSeat, decidedBy, profit,
      capacityA: seats[0].capacityLeft, capacityB: seats[1].capacityLeft,
      scoreA: seats[0].score, scoreB: seats[1].score,
    });
  }
  return { playing, seatBotA: seatBotA.id, seatBotB: seatBotB.id, steps,
           scoreA: seats[0].score, scoreB: seats[1].score };
}

/**
 * Run a full duel: the order sequence twice, seats swapped for playing 2.
 * Returns the complete duel log — the single source every screen renders.
 */
export function runDuel({ seed, botA, botB }) {
  const orders = generateOrders(seed);
  const first = playOnePlaying({ seed, orders, seatBotA: botA, seatBotB: botB, playing: 1 });
  const second = playOnePlaying({ seed, orders, seatBotA: botB, seatBotB: botA, playing: 2 });
  // Totals are per bot, across both playings (botA is seat B in playing 2).
  const totalA = first.scoreA + second.scoreB;
  const totalB = first.scoreB + second.scoreA;
  const log = {
    format: 'botarena-duel-log/v1',
    seed: String(seed),
    botA: botA.id, botB: botB.id,
    tiePrioritySeat: TIE_PRIORITY_SEAT,
    orders,
    playings: [first, second],
    totalA, totalB,
    winner: totalA === totalB ? 'draw' : totalA > totalB ? 'A' : 'B',
  };
  log.hash = hashDuelLog(log);
  return log;
}

/** Canonical text of a duel log (fixed key order, hash field excluded). */
export function canonicalLogText(log) {
  const { hash, ...rest } = log;
  return JSON.stringify(rest);
}

/** Short hash of the duel log: cyrb53 over the canonical text, 12 hex chars. */
export function hashDuelLog(log) {
  const text = canonicalLogText(log);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex = (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  return hex.slice(0, 12);
}

/** Human sentence for why a step ended the way it did (replay screen). */
export function explainStep(step, nameA, nameB) {
  const fmt = (bid, invalid) => (invalid === 'pass' ? 'passed'
    : invalid ? `bid ${bid} (invalid: ${invalid.replaceAll('-', ' ')})` : `bid ${bid}`);
  const head = `${nameA} ${fmt(step.bidA, step.invalidA)} · ${nameB} ${fmt(step.bidB, step.invalidB)}`;
  if (!step.winnerSeat) {
    return `${head} — no valid bid, so this order goes to nobody. ` +
      `Cost is ${step.cost} (3 × ${step.size}) and the ceiling is ${step.ceiling}.`;
  }
  const winnerName = step.winnerSeat === 'A' ? nameA : nameB;
  const winBid = step.winnerSeat === 'A' ? step.bidA : step.bidB;
  const why = step.decidedBy === 'tie-seat-a'
    ? `equal bids — fixed seat priority gives it to seat A`
    : step.decidedBy === 'only-valid-bid'
      ? `the only valid bid`
      : `the lowest valid bid`;
  return `${head} — ${winnerName} wins with ${why}: profit ${winBid} − ${step.cost} = +${step.profit}, ` +
    `capacity −${step.size}.`;
}
