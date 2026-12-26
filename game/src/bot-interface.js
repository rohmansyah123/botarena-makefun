// The BotArena bot interface and the built-in reference bots.
//
// A bot is a plain object with an id, a display name and one function:
//
//   bid(view) -> integer bid | null (pass)
//
// `view` is everything a bot may see on one order (see visibleStateForBot in
// duel-engine.js): orderIndex, ordersLeft, size, ceiling, cost (3 × size),
// capacityLeft (its own, starts at 24 each playing), scoreSoFar, playing
// (1 or 2) and random() — a seeded random source, so even a "random" bot
// replays identically from the duel seed. A bid counts only if it is an
// integer above cost, not above the ceiling, and capacityLeft >= size;
// anything else (or throwing) is treated as no valid bid for that order.
//
// To add a bot: write defineBot({ id, name, blurb, bid }) and add it to
// BOT_ROSTER below. It then appears in the arena pickers, the round-robin
// leaderboard and the version comparison automatically.

export function defineBot({ id, name, family, version, blurb, bid }) {
  return Object.freeze({ id, name, family, version, blurb, bid });
}

/** Bid cost + profit, clamped to the ceiling; pass if that is not valid. */
function bidForProfit(view, profit) {
  if (view.capacityLeft < view.size) return null;
  const bid = Math.min(view.ceiling, view.cost + Math.max(1, Math.round(profit)));
  return bid > view.cost ? bid : null;
}

export const BOT_ROSTER = [
  defineBot({
    id: 'sprint', name: 'Sprint', family: 'Sprint', version: '1.0',
    blurb: 'Bids cost + 1 to win volume; burns capacity early.',
    bid(view) {
      // Volume first: the cheapest legal bid, unless capacity is nearly gone
      // and the order is big — then save the last units for small orders.
      if (view.capacityLeft <= 5 && view.size >= 4) return null;
      return bidForProfit(view, 1);
    },
  }),
  defineBot({
    id: 'marge', name: 'Marge', family: 'Marge', version: '1.0',
    blurb: 'Bids for margin: asks ~55% of the headroom above cost.',
    bid(view) {
      const headroom = view.ceiling - view.cost;
      if (headroom < 2) return null; // not worth a capacity unit
      return bidForProfit(view, headroom * 0.55);
    },
  }),
  defineBot({
    id: 'taktik-v1', name: 'Taktik v1', family: 'Taktik', version: '1.0',
    blurb: 'Adapts margin to remaining capacity: scarce capacity bids high.',
    bid(view) {
      const headroom = view.ceiling - view.cost;
      if (headroom < 1) return null;
      const scarcity = 1 - view.capacityLeft / 24; // 0 fresh → 1 empty
      return bidForProfit(view, 1 + headroom * (0.15 + 0.6 * scarcity));
    },
  }),
  defineBot({
    id: 'taktik-v2', name: 'Taktik v2', family: 'Taktik', version: '2.0',
    blurb: 'v1 + endgame urgency: unspent capacity is worthless at order 30.',
    bid(view) {
      const headroom = view.ceiling - view.cost;
      if (headroom < 1) return null;
      const scarcity = 1 - view.capacityLeft / 24;
      let share = 0.15 + 0.6 * scarcity;
      // If capacity will outlast the remaining orders, dump it cheaply.
      const ordersAfter = view.ordersLeft - 1;
      if (view.capacityLeft - view.size > ordersAfter * 2) share *= 0.35;
      if (view.ordersLeft <= 3) share = Math.min(share, 0.1);
      return bidForProfit(view, 1 + headroom * share);
    },
  }),
  defineBot({
    id: 'taktik-v3', name: 'Taktik v3', family: 'Taktik', version: '3.0',
    blurb: 'v2 + efficiency gate: skips big orders that pay little per unit.',
    bid(view) {
      const headroom = view.ceiling - view.cost;
      if (headroom < 1) return null;
      // Profit per capacity unit is the real currency; a 5-unit order whose
      // ceiling barely clears cost blocks five small profitable orders.
      const bestPerUnit = headroom / view.size;
      const lateDuel = view.ordersLeft <= 6;
      if (!lateDuel && view.size >= 4 && bestPerUnit < 1.6) return null;
      if (!lateDuel && view.capacityLeft < 10 && bestPerUnit < 1.1) return null;
      const scarcity = 1 - view.capacityLeft / 24;
      let share = 0.12 + 0.55 * scarcity;
      const ordersAfter = view.ordersLeft - 1;
      if (view.capacityLeft - view.size > ordersAfter * 2) share *= 0.3;
      if (view.ordersLeft <= 3) share = Math.min(share, 0.08);
      // Small orders are capacity-cheap: shade the bid to actually win them.
      if (view.size <= 2) share *= 0.7;
      return bidForProfit(view, 1 + headroom * share);
    },
  }),
  defineBot({
    id: 'zufall-fix', name: 'Zufall-fix', family: 'Zufall-fix', version: '1.0',
    blurb: 'Seeded pseudo-random bids — wild, but perfectly replayable.',
    bid(view) {
      const headroom = view.ceiling - view.cost;
      if (headroom < 1 || view.capacityLeft < view.size) return null;
      const roll = view.random(); // seeded per duel/order: deterministic
      if (roll < 0.15) return null; // passes ~15% of orders
      return bidForProfit(view, 1 + view.random() * headroom);
    },
  }),
];

export function botById(id) {
  return BOT_ROSTER.find((bot) => bot.id === id) ?? BOT_ROSTER[0];
}
