// Baseline (journey spec R13; Lane A A3.5). Pure. A journey counts once it has passed three runs in a
// row. A failed run, or a journey change classified EXPLICIT, starts the count again; an AUTOMATIC
// change does not.
export const BASELINE_RUNS = 3;

/**
 * @param {Array<{type:'run', passed:boolean} | {type:'change', kind:'automatic'|'explicit'}>} history oldest first
 * @returns {number} passing runs in a row since the last failure or explicit change
 */
export function passStreak(history) {
  let n = 0;
  for (const e of history) {
    if (e.type === 'run') n = e.passed ? n + 1 : 0;
    else if (e.type === 'change' && e.kind !== 'automatic') n = 0;
  }
  return n;
}

export function isBaselined(history) {
  return passStreak(history) >= BASELINE_RUNS;
}
