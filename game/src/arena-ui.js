// BotArena screens: live arena, replay lab, leaderboard, version comparison
// and the developer page. Every screen renders from a real duel log produced
// by duel-engine.js — nothing here invents a result.

import { explainStep, runDuel, START_CAPACITY } from './duel-engine.js';
import { BOT_ROSTER, botById } from './bot-interface.js';
import { compareBotVersions, runRoundRobinLeaderboard } from './league-and-compare.js';
import { downloadDuelLog, exportDuelLogJson, importDuelLogJson } from './log-export-import.js';

const state = {
  screen: 'arena',
  botAId: 'taktik-v3', botBId: 'marge', seed: 'arena-7',
  log: null, pos: 0, playing: false, timer: null,
  replayLog: null, replayPos: 41,
  compareX: 'taktik-v1', compareY: 'taktik-v3', compare: null,
  league: null, notice: null, recent: loadRecent(),
};

function loadRecent() {
  try { return JSON.parse(localStorage.getItem('botarena-recent') ?? '[]'); }
  catch { return []; }
}
function rememberDuel(log) {
  const entry = { seed: log.seed, botA: log.botA, botB: log.botB, hash: log.hash };
  state.recent = [entry, ...state.recent.filter((r) => r.hash !== log.hash)].slice(0, 6);
  try { localStorage.setItem('botarena-recent', JSON.stringify(state.recent)); } catch { /* private mode */ }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Flattened 60 steps of a duel (playing 1 orders 1–30, then playing 2). */
function flatSteps(log) {
  return [...log.playings[0].steps, ...log.playings[1].steps];
}

/** Per-bot totals after `pos` revealed steps (botA is seat B in playing 2). */
function totalsAt(log, pos) {
  let totalA = 0, totalB = 0;
  flatSteps(log).slice(0, pos).forEach((step, i) => {
    if (!step.winnerSeat) return;
    const winnerIsBotA = (step.winnerSeat === 'A') === (i < 30);
    if (winnerIsBotA) totalA += step.profit; else totalB += step.profit;
  });
  return { totalA, totalB };
}

function newDuel() {
  stopPlayback();
  state.log = runDuel({ seed: state.seed, botA: botById(state.botAId), botB: botById(state.botBId) });
  state.pos = 0;
  rememberDuel(state.log);
}

function stopPlayback() {
  state.playing = false;
  if (state.timer) { clearInterval(state.timer); state.timer = null; }
}
function togglePlayback() {
  if (state.playing) { stopPlayback(); render(); return; }
  if (state.pos >= 60) state.pos = 0;
  state.playing = true;
  state.timer = setInterval(() => {
    if (state.pos >= 60) { stopPlayback(); render(); return; }
    state.pos++; render();
  }, 850);
  render();
}

function botOptions(selectedId) {
  return BOT_ROSTER.map((bot) =>
    `<option value="${bot.id}" ${bot.id === selectedId ? 'selected' : ''}>${esc(bot.name)}</option>`).join('');
}

function bidNote(step, seat) {
  const bid = seat === 'A' ? step.bidA : step.bidB;
  const invalid = seat === 'A' ? step.invalidA : step.invalidB;
  if (invalid === 'pass') return '<span class="muted">passed this order</span>';
  if (invalid) return `<span class="invalid">invalid — ${invalid.replaceAll('-', ' ')}</span>`;
  if (step.winnerSeat === seat) {
    return `<span class="profit">wins · profit ${bid} − ${step.cost} = +${step.profit}</span>`;
  }
  if (step.decidedBy === 'tie-seat-a') {
    return '<span class="muted">equal bid — fixed seat-A priority decides</span>';
  }
  return '<span class="muted">valid, but not the lowest</span>';
}

function botCard({ bot, seat, step, revealed, duelTotal }) {
  const bid = step ? (seat === 'A' ? step.bidA : step.bidB) : null;
  const invalid = step ? (seat === 'A' ? step.invalidA : step.invalidB) : null;
  const capacity = step ? (seat === 'A' ? step.capacityA : step.capacityB) : START_CAPACITY;
  const playingScore = step ? (seat === 'A' ? step.scoreA : step.scoreB) : 0;
  const isWinner = revealed && step?.winnerSeat === seat;
  const bidHtml = !revealed
    ? '<div class="bid-big pass">sealed</div><div class="bid-note muted">hidden bid, revealed together</div>'
    : invalid === 'pass' || bid === null
      ? `<div class="bid-big pass">PASS</div><div class="bid-note">${bidNote(step, seat)}</div>`
      : `<div class="bid-big">${bid}</div><div class="bid-note">${bidNote(step, seat)}</div>`;
  return `<section class="bot-card seat-${seat.toLowerCase()} ${isWinner ? 'winner' : ''}">
    <span class="seat-tag">SEAT ${seat}${seat === 'A' ? ' · tie priority' : ''}</span>
    <div class="bot-name">${esc(bot.name)}</div>
    <div class="bot-blurb">${esc(bot.blurb)}</div>
    ${bidHtml}
    <div class="meters">
      <div>Capacity left <b class="mono">${capacity} / ${START_CAPACITY}</b>
        <div class="cap-bar"><div class="cap-fill" style="width:${(capacity / START_CAPACITY) * 100}%"></div></div>
      </div>
      <div><div class="muted small" style="text-align:right">duel score</div>
        <div class="score-num">${duelTotal}</div>
        <div class="muted small" style="text-align:right">this playing ${playingScore}</div></div>
    </div>
  </section>`;
}

/** The two seat cards + order header for the step at `pos` (1–60 revealed). */
function duelStage(log, pos) {
  const steps = flatSteps(log);
  const step = pos > 0 ? steps[pos - 1] : steps[0];
  const playing = pos > 30 ? 2 : 1;
  const seatBotA = botById(playing === 1 ? log.botA : log.botB);
  const seatBotB = botById(playing === 1 ? log.botB : log.botA);
  const { totalA, totalB } = totalsAt(log, pos);
  const totalFor = (bot) => (bot.id === log.botA ? totalA : totalB);
  const revealed = pos > 0;
  const verdict = !revealed
    ? 'Both bots bid in secret. Press play or step to reveal order 1.'
    : pos >= 60
      ? (log.winner === 'draw'
        ? `Duel drawn ${log.totalA} – ${log.totalB} over both playings.`
        : `<span class="gold">${esc(botById(log.winner === 'A' ? log.botA : log.botB).name)} wins the duel ` +
          `${Math.max(log.totalA, log.totalB)} – ${Math.min(log.totalA, log.totalB)}</span> over both playings.`)
      : step.winnerSeat
        ? `<span class="gold">${esc((step.winnerSeat === 'A' ? seatBotA : seatBotB).name)}</span> takes order ` +
          `${step.orderIndex + 1} for +${step.profit} profit.`
        : `No valid bid — order ${step.orderIndex + 1} goes to nobody.`;
  return `
  <div class="panel order-card">
    <div class="order-meta"><span class="playing">Playing ${playing} of 2</span>
      ${playing === 2 ? '(seats swapped, capacity reset to 24)' : ''} · Order ${step.orderIndex + 1} / 30</div>
    <div class="order-big">Deliver <span class="size-blocks">${'▮'.repeat(step.size)}</span>
      ${step.size} unit${step.size > 1 ? 's' : ''} · ceiling <span class="ceil">${step.ceiling} pts</span>
      <span class="muted" style="font-size:19px">· cost ${step.cost} (3 × ${step.size})</span></div>
  </div>
  <div class="versus">
    ${botCard({ bot: seatBotA, seat: 'A', step: revealed ? step : null, revealed, duelTotal: totalFor(seatBotA) })}
    <div class="vs-badge">VS<span class="tie-note">lowest valid bid wins · equal bids → seat A</span></div>
    ${botCard({ bot: seatBotB, seat: 'B', step: revealed ? step : null, revealed, duelTotal: totalFor(seatBotB) })}
  </div>
  <p class="verdict">${verdict}</p>`;
}

function timelineHtml(log, pos) {
  const playing = pos > 30 ? 2 : 1;
  const steps = log.playings[playing - 1].steps;
  const current = pos === 0 ? -1 : (pos - 1) % 30;
  const cells = steps.map((step, i) => {
    const revealed = playing === 1 ? i < pos : i < pos - 30;
    const cls = !revealed ? '' : step.winnerSeat === 'A' ? 'won-a'
      : step.winnerSeat === 'B' ? 'won-b' : 'nobody';
    return `<div class="cell ${cls} ${i === current ? 'current' : ''}" data-action="jump"
      data-pos="${(playing - 1) * 30 + i + 1}" title="Order ${i + 1}: size ${step.size}, ceiling ${step.ceiling}">${i + 1}</div>`;
  }).join('');
  const nameA = botById(playing === 1 ? log.botA : log.botB).name;
  const nameB = botById(playing === 1 ? log.botB : log.botA).name;
  return `<div class="legend"><span><span class="dot" style="background:var(--a)"></span>${esc(nameA)} (seat A)</span>
    <span><span class="dot" style="background:var(--b)"></span>${esc(nameB)} (seat B)</span>
    <span><span class="dot" style="background:#2a3648"></span>no valid bid / not yet played</span>
    <span class="muted">playing ${playing} timeline — click an order to jump</span></div>
    <div class="timeline">${cells}</div>`;
}

/** Cumulative duel score per bot across all 60 steps, marker at `pos`. */
function scoreChartSvg(log, pos) {
  const steps = flatSteps(log);
  const seriesA = [0], seriesB = [0];
  steps.forEach((step, i) => {
    let a = seriesA[i], b = seriesB[i];
    if (step.winnerSeat) {
      const winnerIsBotA = (step.winnerSeat === 'A') === (i < 30);
      if (winnerIsBotA) a += step.profit; else b += step.profit;
    }
    seriesA.push(a); seriesB.push(b);
  });
  const max = Math.max(10, ...seriesA, ...seriesB);
  const W = 1000, H = 118, pad = 8;
  const x = (i) => pad + (i / 60) * (W - pad * 2);
  const y = (v) => H - 14 - (v / max) * (H - 30);
  const line = (series) => series.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const revealed = (series) => series.slice(0, pos + 1)
    .map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `<div class="chart-wrap panel" style="padding:10px 14px">
    <div class="legend"><b style="color:var(--ink)">Cumulative duel score</b>
      <span><span class="dot" style="background:var(--a)"></span>${esc(botById(log.botA).name)}</span>
      <span><span class="dot" style="background:var(--b)"></span>${esc(botById(log.botB).name)}</span>
      <span class="muted">faint = full duel ahead · bright = played so far · dashed line = seat swap</span></div>
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Cumulative score chart">
      <line x1="${x(30)}" y1="6" x2="${x(30)}" y2="${H - 12}" stroke="#44546c" stroke-dasharray="5 5"/>
      <path d="${line(seriesA)}" fill="none" stroke="var(--a)" stroke-opacity=".25" stroke-width="2.5"/>
      <path d="${line(seriesB)}" fill="none" stroke="var(--b)" stroke-opacity=".25" stroke-width="2.5"/>
      <path d="${revealed(seriesA)}" fill="none" stroke="var(--a)" stroke-width="3.5"/>
      <path d="${revealed(seriesB)}" fill="none" stroke="var(--b)" stroke-width="3.5"/>
      <circle cx="${x(pos)}" cy="${y(seriesA[pos])}" r="5" fill="var(--a)"/>
      <circle cx="${x(pos)}" cy="${y(seriesB[pos])}" r="5" fill="var(--b)"/>
    </svg></div>`;
}

function arenaScreen() {
  const log = state.log;
  return `
  <div class="how">
    <div class="step"><span class="n">1</span><div><b>Sealed bids</b>
      <span>30 delivery orders. Both bots bid in secret — lowest valid bid wins.</span></div></div>
    <div class="step"><span class="n">2</span><div><b>Capacity is the budget</b>
      <span>24 units each. Profit = bid − 3 × size. Spend it all early and you starve.</span></div></div>
    <div class="step"><span class="n">3</span><div><b>Same seed, same duel</b>
      <span>Seats swap and the 30 orders replay. Seed + log hash prove it.</span></div></div>
  </div>
  <div class="arena-grid">
    <aside class="panel controls">
      <h3>Duel setup</h3>
      <div><label for="bot-a">Bot A (seat A first)</label>
        <select id="bot-a" data-field="botAId">${botOptions(state.botAId)}</select></div>
      <div><label for="bot-b">Bot B</label>
        <select id="bot-b" data-field="botBId">${botOptions(state.botBId)}</select></div>
      <div><label for="seed">Seed</label>
        <input id="seed" type="text" data-field="seed" value="${esc(state.seed)}" spellcheck="false"></div>
      <button class="primary" data-action="new-duel" style="width:100%">Run this duel</button>
      <div class="transport">
        <button data-action="back" title="Step back" ${state.pos === 0 ? 'disabled' : ''}>⏮</button>
        <button data-action="play" title="Play / pause">${state.playing ? '⏸' : '▶'}</button>
        <button data-action="step" title="Step forward" ${state.pos >= 60 ? 'disabled' : ''}>⏭</button>
        <button data-action="finish" title="Jump to the end">⏩</button>
      </div>
      <div class="seed-chip">seed <b>${esc(log.seed)}</b><br>
        <span class="muted">log hash</span><br><b class="hash-line">${log.hash}</b></div>
      <div class="rules-box"><b>Rules.</b> Bid must beat cost (3 × size), stay at or
        under the ceiling, and fit your remaining capacity — or it does not count.
        No valid bid, nobody gets the order. Equal bids go to seat A, always.</div>
    </aside>
    <section>
      ${duelStage(log, state.pos)}
      <div class="panel" style="padding:12px 14px">${timelineHtml(log, state.pos)}</div>
      ${scoreChartSvg(log, state.pos)}
    </section>
  </div>`;
}

function replayScreen() {
  const log = state.replayLog ?? state.log;
  const pos = Math.max(1, Math.min(60, state.replayPos));
  const step = flatSteps(log)[pos - 1];
  const playing = pos > 30 ? 2 : 1;
  const nameA = botById(playing === 1 ? log.botA : log.botB).name;
  const nameB = botById(playing === 1 ? log.botB : log.botA).name;
  const recent = state.recent.map((r) =>
    `<button data-action="open-recent" data-seed="${esc(r.seed)}" data-a="${r.botA}" data-b="${r.botB}">
      ${esc(botById(r.botA).name)} vs ${esc(botById(r.botB).name)} · ${esc(r.seed)} · ${r.hash.slice(0, 6)}…</button>`).join('');
  return `
  <div class="panel replay-hero">
    <div class="replay-ids">
      <div><div class="lbl">Replay lab — seed</div>
        <div class="seed-huge">${esc(log.seed)}</div></div>
      <div><div class="lbl">duel-log hash</div>
        <div class="hash-huge">${log.hash}</div></div>
    </div>
    <p class="muted" style="margin:6px 0 0">Same seed + same bots = this exact log, every time.
      ${esc(botById(log.botA).name)} vs ${esc(botById(log.botB).name)} ·
      final ${log.totalA} – ${log.totalB}${log.winner === 'draw' ? ' (draw)' :
        ` · ${esc(botById(log.winner === 'A' ? log.botA : log.botB).name)} wins`}</p>
    <div class="scrub">
      <button data-action="replay-back">⏮</button>
      <input type="range" min="1" max="60" value="${pos}" data-field="replayPos"
        aria-label="Scrub through the 60 orders of the duel">
      <button data-action="replay-step">⏭</button>
      <b class="mono" style="font-size:18px">step ${pos} / 60</b>
    </div>
    <div class="muted small">Playing ${playing} of 2 · order ${step.orderIndex + 1} of 30 — drag the scrubber, every order explains itself below.</div>
  </div>
  <div style="height:14px"></div>
  ${duelStage(log, pos)}
  <p class="why"><b>Why:</b> ${esc(explainStep(step, nameA, nameB))}</p>
  <div class="panel" style="padding:12px 14px;margin-top:12px">${timelineHtml(log, pos)}</div>
  <div class="panel" style="margin-top:14px">
    <h3>Open a finished duel by seed</h3>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <select data-field="botAId" aria-label="Bot A">${botOptions(state.botAId)}</select>
      <select data-field="botBId" aria-label="Bot B">${botOptions(state.botBId)}</select>
      <input type="text" data-field="seed" value="${esc(state.seed)}" aria-label="Seed" spellcheck="false">
      <button class="primary" data-action="open-seed">Open replay</button>
      <button data-action="download-log">Export log JSON</button>
    </div>
    ${recent ? `<div class="recent">${recent}</div>` : ''}
  </div>`;
}

function leaderboardScreen() {
  if (!state.league) state.league = runRoundRobinLeaderboard(BOT_ROSTER);
  const { ranked, matrix, duelsPerPair } = state.league;
  const maxPts = ranked[0].points;
  const rows = ranked.map((row, i) => `<tr class="${i === 0 ? 'champion' : ''}">
    <td class="rank">${i === 0 ? '🏆 ' : ''}${i + 1}</td>
    <td><b style="font-size:17px">${esc(row.bot.name)}</b><div class="muted small">${esc(row.bot.blurb)}</div></td>
    <td class="num">${row.wins}</td><td class="num">${row.draws}</td><td class="num">${row.losses}</td>
    <td class="num"><b>${row.points}</b></td>
    <td><div class="pts-bar"><div class="pts-fill" style="width:${(row.points / maxPts) * 100}%"></div></div></td>
    <td class="num">${row.avgScore.toFixed(1)}</td></tr>`).join('');
  const head = BOT_ROSTER.map((b) => `<th>${esc(b.name.replace('Taktik ', 'T'))}</th>`).join('');
  const matrixRows = BOT_ROSTER.map((a) => `<tr><td><b>${esc(a.name)}</b></td>${
    BOT_ROSTER.map((b) => {
      if (a.id === b.id) return '<td class="self">—</td>';
      const direct = matrix.get(`${a.id}|${b.id}`);
      const cell = direct ?? matrix.get(`${b.id}|${a.id}`);
      const wins = direct ? cell.winsA : cell.winsB;
      const losses = direct ? cell.winsB : cell.winsA;
      const cls = wins > losses ? 'strong' : wins < losses ? 'weak' : '';
      return `<td class="${cls}">${wins}–${cell.draws}–${losses}</td>`;
    }).join('')}</tr>`).join('');
  return `
  <div class="two-col">
    <section class="panel">
      <h3>Round-robin leaderboard — every pair, both seat orders</h3>
      <p class="muted small" style="margin-top:-4px">${duelsPerPair} seeds per pair ·
        each duel plays the 30 orders twice with seats swapped · 3 pts win, 1 pt draw ·
        computed live by the duel engine, never stored.</p>
      <table><thead><tr><th>#</th><th>Bot</th><th class="num">W</th><th class="num">D</th>
        <th class="num">L</th><th class="num">League pts</th><th></th><th class="num">Avg score</th></tr></thead>
        <tbody>${rows}</tbody></table>
      <p class="small muted">Watch Sprint: it wins almost every early order at cost + 1,
        empties its 24 capacity, then watches the profitable orders go by. Volume is a trap;
        profit per capacity unit is the game.</p>
    </section>
    <section class="panel">
      <h3>Head-to-head matrix (W–D–L from the row bot)</h3>
      <table class="matrix"><thead><tr><th></th>${head}</tr></thead><tbody>${matrixRows}</tbody></table>
      <p class="small muted">Marge posts the highest average score yet loses the league:
        she farms weak bots and drops the head-to-heads that decide the table.
        Taktik v3's efficiency gate is what separates it.</p>
      <button data-action="rerun-league">Re-run the whole league</button>
    </section>
  </div>`;
}

function compareScreen() {
  if (!state.compare) runCompare();
  const c = state.compare;
  const t = c.totals;
  const delta = t.yScore - t.xScore;
  const perOpp = c.perOpponent.map((row) => `<tr>
    <td><b>${esc(row.opponent.name)}</b></td>
    <td class="num">${row.xScore} <span class="muted">(${row.xWins}W)</span></td>
    <td class="num">${row.yScore} <span class="muted">(${row.yWins}W)</span></td>
    <td class="num ${row.yScore - row.xScore >= 0 ? 'delta-pos' : 'delta-neg'}">
      ${row.yScore - row.xScore >= 0 ? '+' : ''}${row.yScore - row.xScore}</td></tr>`).join('');
  const changed = c.changedOrders.slice(0, 40).map((o) => `<tr>
    <td>${esc(o.opponent)}</td><td class="mono">${esc(o.seed)}</td>
    <td class="num">P${o.playing} #${o.orderIndex + 1}</td>
    <td class="num">${o.size}u / ≤${o.ceiling}</td>
    <td class="num">${o.xBid ?? 'pass'} → ${o.yBid ?? 'pass'}</td>
    <td class="num">${o.xProfit} → ${o.yProfit}</td>
    <td class="num ${o.delta >= 0 ? 'delta-pos' : 'delta-neg'}">${o.delta >= 0 ? '+' : ''}${o.delta}</td></tr>`).join('');
  return `
  <div class="panel" style="margin-bottom:14px">
    <h3>Version comparison — same opponents, same seeds, only the version changes</h3>
    <div style="display:flex;gap:10px;align-items:end;flex-wrap:wrap">
      <div><label>Version X (old)</label><select data-field="compareX">${botOptions(state.compareX)}</select></div>
      <div style="font:800 22px var(--mono);color:var(--faint);padding-bottom:6px">→</div>
      <div><label>Version Y (new)</label><select data-field="compareY">${botOptions(state.compareY)}</select></div>
      <button class="primary" data-action="run-compare">Run comparison</button>
      <span class="muted small">vs Sprint, Marge, Zufall-fix · ${c.seeds.length} seeds each · ${t.duels} duels per version</span>
    </div>
  </div>
  <div class="two-col">
    <section class="panel">
      <h3>${esc(c.versionX.name)} → ${esc(c.versionY.name)}: the difference</h3>
      <div style="display:flex;gap:26px;align-items:center;flex-wrap:wrap">
        <div><div class="muted small">TOTAL SCORE DELTA (Y − X)</div>
          <div class="big-delta ${delta >= 0 ? 'delta-pos' : 'delta-neg'}">${delta >= 0 ? '+' : ''}${delta}</div></div>
        <div><div class="muted small">DUEL WINS</div>
          <div class="big-delta" style="font-size:34px">${t.xWins} → ${t.yWins}<span class="muted" style="font-size:19px"> / ${t.duels}</span></div></div>
        <div><div class="muted small">AVG SCORE / DUEL</div>
          <div class="big-delta" style="font-size:34px">${(t.xScore / t.duels).toFixed(1)} → ${(t.yScore / t.duels).toFixed(1)}</div></div>
      </div>
      <table style="margin-top:10px"><thead><tr><th>Opponent</th>
        <th class="num">${esc(c.versionX.name)} score</th><th class="num">${esc(c.versionY.name)} score</th>
        <th class="num">Δ</th></tr></thead><tbody>${perOpp}</tbody></table>
      <p class="small muted">Identical seeds mean identical orders — every point of difference
        is the new version's own bidding: its margin curve, its endgame urgency, and the
        orders it now refuses to waste capacity on.</p>
    </section>
    <section class="panel">
      <h3>Orders where the result changed (${c.changedOrders.length} of ${t.duels * 60}, biggest first)</h3>
      <div class="scroll-list"><table><thead><tr><th>Opponent</th><th>Seed</th><th class="num">Order</th>
        <th class="num">Size / ceiling</th><th class="num">Bid X → Y</th><th class="num">Profit X → Y</th>
        <th class="num">Δ</th></tr></thead><tbody>${changed}</tbody></table></div>
    </section>
  </div>`;
}

function runCompare() {
  const opponents = ['sprint', 'marge', 'zufall-fix']
    .map(botById)
    .filter((bot) => bot.id !== state.compareX && bot.id !== state.compareY);
  state.compare = compareBotVersions({
    versionX: botById(state.compareX), versionY: botById(state.compareY), opponents,
  });
}

function developerScreen() {
  const log = state.replayLog ?? state.log;
  return `
  <div class="two-col">
    <section class="panel">
      <h3>Developer page — the bot interface</h3>
      <p class="small muted">A bot is one JavaScript function. It receives only what the
        rules let it see and returns an integer bid, or <span class="mono">null</span> to pass.
        A bid counts only above cost (3 × size), at or under the ceiling, with capacity to spare.</p>
      <pre class="code">// game/src/bot-interface.js — add yours to BOT_ROSTER
export const myBot = defineBot({
  id: 'my-bot', name: 'MyBot', family: 'MyBot', version: '1.0',
  blurb: 'What it does, in one line.',
  bid(view) {
    // view: { orderIndex, ordersLeft, size, ceiling, cost,
    //         capacityLeft, scoreSoFar, playing, random() }
    if (view.capacityLeft &lt; view.size) return null;   // pass
    const headroom = view.ceiling - view.cost;
    if (headroom &lt; 1) return null;                    // no profit possible
    return view.cost + Math.max(1, Math.round(headroom * 0.3));
  },
});</pre>
      <p class="small muted"><b style="color:var(--ink)">Determinism contract:</b> never call
        <span class="mono">Math.random()</span> or read the clock inside <span class="mono">bid()</span> —
        use <span class="mono">view.random()</span>, which is seeded per duel, bot, playing and order,
        so your bot replays identically from the seed. Add the bot to
        <span class="mono">BOT_ROSTER</span> and it joins the arena, league and comparison automatically.</p>
    </section>
    <section class="panel">
      <h3>Duel log — JSON export / import</h3>
      <p class="small muted">Current log: <span class="mono">${esc(log.seed)}</span> ·
        hash <span class="mono" style="color:var(--a)">${log.hash}</span>.
        Import re-runs the duel from its seed and refuses the file unless the hash matches —
        an edited log cannot sneak in.</p>
      <textarea class="log-io" id="log-io" spellcheck="false"
        placeholder="Export fills this box; paste a log here and import it."></textarea>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
        <button data-action="export-log">Export to box</button>
        <button data-action="download-log">Download .json</button>
        <button class="primary" data-action="import-log">Import &amp; verify</button>
        <label style="text-transform:none;letter-spacing:0;font-size:14px;margin:0">
          <input type="file" id="log-file" accept=".json,application/json" style="display:none">
          <button data-action="pick-file" type="button">Import from file…</button></label>
      </div>
      ${state.notice ? `<div class="notice ${state.notice.kind}">${esc(state.notice.text)}</div>` : ''}
    </section>
  </div>`;
}

const SCREENS = [
  ['arena', '⚔ Arena'], ['replay', '⏪ Replay'], ['leaderboard', '🏆 Leaderboard'],
  ['compare', '⇄ Compare versions'], ['developer', '⌨ Developer'],
];

function render() {
  const body = state.screen === 'arena' ? arenaScreen()
    : state.screen === 'replay' ? replayScreen()
    : state.screen === 'leaderboard' ? leaderboardScreen()
    : state.screen === 'compare' ? compareScreen()
    : developerScreen();
  document.getElementById('app').innerHTML = `
    <header>
      <div><div class="logo">BOT<span class="arena">ARENA</span></div>
        <div class="logo-sub">replayable sealed-bid duels for autonomous bots</div></div>
      <nav class="tabs">${SCREENS.map(([id, label]) =>
        `<button data-action="screen" data-screen="${id}" class="${state.screen === id ? 'active' : ''}">${label}</button>`).join('')}
      </nav>
    </header>
    <main>${body}</main>
    <footer>BotArena runs fully offline from static files — no network, no accounts, no tracking.
      30 orders · 24 capacity · cost 3/unit · lowest valid bid wins · equal bids → seat A · seats swap, then it all replays.</footer>`;
}

document.addEventListener('click', (event) => {
  const el = event.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  if (action === 'screen') { stopPlayback(); state.screen = el.dataset.screen; }
  else if (action === 'new-duel') newDuel();
  else if (action === 'play') { togglePlayback(); return; }
  else if (action === 'step') { stopPlayback(); state.pos = Math.min(60, state.pos + 1); }
  else if (action === 'back') { stopPlayback(); state.pos = Math.max(0, state.pos - 1); }
  else if (action === 'finish') { stopPlayback(); state.pos = 60; }
  else if (action === 'jump') {
    const pos = Number(el.dataset.pos);
    if (state.screen === 'replay') state.replayPos = pos; else { stopPlayback(); state.pos = pos; }
  }
  else if (action === 'replay-step') state.replayPos = Math.min(60, state.replayPos + 1);
  else if (action === 'replay-back') state.replayPos = Math.max(1, state.replayPos - 1);
  else if (action === 'open-seed') {
    state.replayLog = runDuel({ seed: state.seed, botA: botById(state.botAId), botB: botById(state.botBId) });
    state.replayPos = 1; rememberDuel(state.replayLog);
  }
  else if (action === 'open-recent') {
    state.replayLog = runDuel({ seed: el.dataset.seed, botA: botById(el.dataset.a), botB: botById(el.dataset.b) });
    state.replayPos = 1;
  }
  else if (action === 'rerun-league') state.league = runRoundRobinLeaderboard(BOT_ROSTER);
  else if (action === 'run-compare') runCompare();
  else if (action === 'export-log') {
    render();
    document.getElementById('log-io').value = exportDuelLogJson(state.replayLog ?? state.log);
    return;
  }
  else if (action === 'download-log') { downloadDuelLog(state.replayLog ?? state.log); return; }
  else if (action === 'pick-file') { document.getElementById('log-file').click(); return; }
  else if (action === 'import-log') {
    try {
      const { log } = importDuelLogJson(document.getElementById('log-io').value);
      state.replayLog = log; state.replayPos = 1; rememberDuel(log);
      state.notice = { kind: 'ok', text: `Verified: seed "${log.seed}" re-runs to hash ${log.hash}. Open the Replay tab to scrub it.` };
    } catch (err) {
      state.notice = { kind: 'err', text: err.message };
    }
  }
  render();
});

document.addEventListener('change', (event) => {
  const field = event.target.dataset?.field;
  if (event.target.id === 'log-file' && event.target.files?.[0]) {
    event.target.files[0].text().then((text) => {
      try {
        const { log } = importDuelLogJson(text);
        state.replayLog = log; state.replayPos = 1; rememberDuel(log);
        state.notice = { kind: 'ok', text: `Verified file: seed "${log.seed}", hash ${log.hash}.` };
      } catch (err) { state.notice = { kind: 'err', text: err.message }; }
      render();
    });
    return;
  }
  if (!field) return;
  state[field] = field === 'replayPos' ? Number(event.target.value) : event.target.value;
  if (field === 'compareX' || field === 'compareY') runCompare();
  render();
});
document.addEventListener('input', (event) => {
  if (event.target.dataset?.field === 'replayPos') {
    state.replayPos = Number(event.target.value);
    render();
    // Keep the scrubber focused after re-render so dragging stays smooth.
    document.querySelector('input[data-field="replayPos"]')?.focus();
  }
});

// Boot. ?shot=arena|replay|leaderboard|compare pins a deterministic frame
// for screenshots; plain visits start on the arena, ready to play.
const params = new URLSearchParams(location.search);
if (params.get('seed')) state.seed = params.get('seed');
newDuel();
const shot = params.get('shot');
if (shot === 'arena') { state.screen = 'arena'; state.pos = 18; } // 7–7 tie: seat priority on show
else if (shot === 'replay') { state.screen = 'replay'; state.replayLog = state.log; state.replayPos = 41; }
else if (shot === 'leaderboard') state.screen = 'leaderboard';
else if (shot === 'compare') state.screen = 'compare';
else if (shot === 'developer') state.screen = 'developer';
render();
