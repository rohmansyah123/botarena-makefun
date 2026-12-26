// Duel-log JSON export and import for the developer page.
//
// Export: the full duel log (seed, both bots, all 30 orders, both playings
// step by step, totals) plus its short hash, as one JSON document.
// Import: parse such a document, re-run the duel from its seed and bots,
// and verify the hash — an imported log is only accepted if the engine
// reproduces it exactly, which is the determinism guarantee made tangible.

import { hashDuelLog, runDuel } from './duel-engine.js';
import { botById } from './bot-interface.js';

export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

export function downloadDuelLog(log) {
  const blob = new Blob([exportDuelLogJson(log)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `botarena-${log.seed}-${log.hash}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Import a duel log from JSON text. Returns { log, verified } where log is
 * the engine's own re-run (never the pasted bytes trusted blindly) and
 * verified says the pasted hash matched the re-run. Throws with a readable
 * message on malformed input.
 */
export function importDuelLogJson(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error('That is not valid JSON.'); }
  if (parsed?.format !== 'botarena-duel-log/v1') {
    throw new Error('Expected a botarena-duel-log/v1 document (export one first).');
  }
  if (typeof parsed.seed !== 'string' || !parsed.botA || !parsed.botB) {
    throw new Error('The log is missing its seed or bot ids.');
  }
  const rerun = runDuel({ seed: parsed.seed, botA: botById(parsed.botA), botB: botById(parsed.botB) });
  const verified = parsed.hash === rerun.hash && hashDuelLog(parsed) === rerun.hash;
  if (!verified) {
    throw new Error(
      `Hash mismatch: the file claims ${parsed.hash ?? '(none)'}, re-running seed ` +
      `"${parsed.seed}" gives ${rerun.hash}. The log was edited or the bots changed.`,
    );
  }
  return { log: rerun, verified };
}
