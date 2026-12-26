# BotArena — replayable duel arena for autonomous bots

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/rohmansyah123/botarena-makefun/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/rohmansyah123/botarena-makefun/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena is a replay lab for bidding bots.** Two autonomous strategies bid
sealed bids on 30 delivery orders; you watch the duel order by order, scrub a
loss back move by move from its seed, run the whole league, and diff two
versions of your own bot on identical tasks to see exactly which orders your
change won or threw away.

## The discipline: sealed-bid delivery orders

- A duel has exactly **30 delivery orders**. Each needs **1–5 capacity
  units** and pays at most **8–28 points** (its price ceiling).
- Each bot starts each playing with **24 capacity units**.
- On every order both bots see the order size, the ceiling and their own
  remaining capacity, and submit one hidden integer bid, or pass.
- A bid is valid only **above the bot's cost (3 points per capacity unit)**,
  **not above the ceiling**, with **enough capacity left**. The **lowest
  valid bid wins**; on equal bids the fixed **seat-A priority** decides
  (shown on every screen). No valid bid: the order goes to nobody.
- The winner spends the capacity and earns **its own bid minus its cost**.
- The same order sequence is played **twice with the seats swapped**
  (capacity reset to 24). Higher total wins; equal totals are a draw.

The trap the arena teaches: winning orders is easy — Sprint bids cost + 1 and
wins almost everything early, empties its 24 capacity, then watches the
profitable orders pass. Profit **per capacity unit** is the real currency.

## Screens

1. **Arena / live duel** — pick bot A, bot B and a seed; play, pause, step
   forward/back through all 60 orders with both bids, the winner, capacity
   left, running score, an order timeline and a cumulative-score chart.
2. **Replay lab** — open any finished duel from its seed and scrub every
   order; the seed and the duel-log hash are set in large type, and every
   order explains why it was won, lost, tied or went to nobody.
3. **Leaderboard** — round-robin of all six built-in bots (every pair,
   10 seeds, both seat orders in every duel): wins/draws/losses, league
   points (3/1), average score, plus a head-to-head matrix.
4. **Version comparison** — version X vs version Y against the same three
   opponents on the same seeds: score delta, duel wins, per-opponent table,
   and every order where the result changed, biggest swing first.
5. **Developer page** — the bot interface, how to add a bot, and JSON export
   / import of a full duel log. Import re-runs the duel from its seed and
   refuses the file unless the hash matches.

## Built-in bots (all deterministic)

| Bot | Strategy |
|---|---|
| **Sprint** | Bids cost + 1 for volume; burns capacity early. |
| **Marge** | Bids for margin, ~55% of the headroom above cost. |
| **Taktik v1** | Adapts margin to remaining capacity: scarce capacity bids high. |
| **Taktik v2** | v1 + endgame urgency — unspent capacity is worthless at order 30. |
| **Taktik v3** | v2 + efficiency gate — skips big orders that pay little per unit. |
| **Zufall-fix** | Seeded pseudo-random bids; wild, but perfectly replayable. |

## Determinism

The same seed and the same two bots always produce exactly the same duel
log. The engine (`game/src/duel-engine.js`) is a pure function of
(seed, bot A, bot B): no clock, no `Math.random`, no shared state. Even
Zufall-fix draws from `view.random()`, seeded per duel, bot, playing and
order. The replay screen shows the seed and a 12-hex-character hash of the
canonical log; export a log, edit one number, and import will reject it.

## Open the app

No build step, no network, no accounts. Serve the static files and open in
desktop Chrome (ES modules need an HTTP origin):

```sh
node serve.ts          # then open http://localhost:8080
```

Any static file server pointed at `game/` works the same.

## Bot interface — add your own bot

A bot is a JavaScript function that receives the visible state and returns
an integer bid or `null` (pass):

```js
// game/src/bot-interface.js — add yours to BOT_ROSTER
export const myBot = defineBot({
  id: 'my-bot', name: 'MyBot', family: 'MyBot', version: '1.0',
  blurb: 'What it does, in one line.',
  bid(view) {
    // view: { orderIndex, ordersLeft, size, ceiling, cost,
    //         capacityLeft, scoreSoFar, playing, random() }
    if (view.capacityLeft < view.size) return null;   // pass
    const headroom = view.ceiling - view.cost;
    if (headroom < 1) return null;                    // no profit possible
    return view.cost + Math.max(1, Math.round(headroom * 0.3));
  },
});
```

Add it to `BOT_ROSTER` in `game/src/bot-interface.js` and it appears in the
arena pickers, the round-robin leaderboard and the version comparison
automatically. Determinism contract: never call `Math.random()` or read the
clock inside `bid()` — use `view.random()`.

## Layout

- `game/index.html` — the app shell; `game/src/` holds the duel engine,
  bot interface + roster, league/comparison, log export/import, UI and CSS.
- `main.ts` (Node 22, standard library only) copies `game/` and
  `screenshots/` to `/output` and writes `dossier.json` with the vendored
  make.fun library in `vendor/`, unchanged.
- `shots.json` lists the four screenshots and the deterministic
  `?shot=…&seed=arena-7` frames they were captured from.

No third-party libraries, fonts, images or network requests anywhere.
Licensed under the MIT License (see `LICENSE`).
