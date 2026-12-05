// classifyJourneyChange (journey spec R7, S3; Lane A A3.4). Pure.
// AUTOMATIC only when the element-name set AND the contract block are unchanged. Everything else is
// EXPLICIT (owner approval). Fail closed: if either side cannot be read fully, the result is explicit.
// Each result carries a stable `label` the report shows, plus every reason found.
import { readJourneyFile } from './journey-file.mjs';
import { CONTRACT_SCHEMA } from './contract.mjs';

/** Stable labels, most significant first; the first one found is the result's label. */
export const CHANGE_LABELS = [
  'new-journey', 'retired-journey', 'unreadable',
  'name-changed', 'role-changed', 'start-changed', 'screen-changed',
  'end-check-removed', 'end-check-added', 'end-check-changed', 'description-changed',
  'element-names-changed', 'steps-only',
];

const withDefaults = (c) => {
  const out = { ...c };
  for (const [k, s] of Object.entries(CONTRACT_SCHEMA.properties)) if (!(k in out) && 'default' in s) out[k] = s.default;
  return out;
};
const key = (v) => JSON.stringify(v, Object.keys(v ?? {}).sort());
const endKey = (e) => JSON.stringify(Object.fromEntries(Object.entries(e).sort(([a], [b]) => a.localeCompare(b))));

/**
 * @param {string|null} before  journey file source before the change (null = new file)
 * @param {string|null} after   source after the change (null = file removed / retired)
 * @returns {{ kind: 'automatic'|'explicit', label: string, reasons: string[], detail: string[] }}
 */
export function classifyJourneyChange(before, after) {
  const reasons = new Set();
  const detail = [];
  if (before == null && after == null) throw new Error('classifyJourneyChange: nothing to compare');
  if (before == null) reasons.add('new-journey');
  if (after == null) reasons.add('retired-journey');
  if (before != null && after != null) {
    const a = readJourneyFile(before);
    const b = readJourneyFile(after);
    if (a.problems.length || b.problems.length || !a.contract || !b.contract) {
      reasons.add('unreadable');
      detail.push(...a.problems.map((p) => `before: ${p}`), ...b.problems.map((p) => `after: ${p}`));
    } else {
      const ca = withDefaults(a.contract);
      const cb = withDefaults(b.contract);
      for (const [f, label] of [['name', 'name-changed'], ['role', 'role-changed'], ['start', 'start-changed'], ['screen', 'screen-changed'], ['description', 'description-changed']]) {
        if (key(ca[f]) !== key(cb[f])) { reasons.add(label); detail.push(`${f}: ${JSON.stringify(ca[f])} → ${JSON.stringify(cb[f])}`); }
      }
      const ea = (ca.ends ?? []).map(endKey);
      const eb = (cb.ends ?? []).map(endKey);
      const kindsA = (ca.ends ?? []).map((e) => e.kind);
      const kindsB = (cb.ends ?? []).map((e) => e.kind);
      const removed = ea.filter((e) => !eb.includes(e));
      const added = eb.filter((e) => !ea.includes(e));
      if (removed.length || added.length) {
        if (kindsA.some((k) => !kindsB.includes(k)) || kindsA.length > kindsB.length) reasons.add('end-check-removed');
        else if (kindsB.some((k) => !kindsA.includes(k)) || kindsB.length > kindsA.length) reasons.add('end-check-added');
        else reasons.add('end-check-changed');
        detail.push(...removed.map((e) => `end check removed or changed: ${e}`), ...added.map((e) => `end check added or changed: ${e}`));
      }
      if (key(a.names) !== key(b.names)) {
        reasons.add('element-names-changed');
        detail.push(...a.names.filter((n) => !b.names.includes(n)).map((n) => `name dropped: ${n}`), ...b.names.filter((n) => !a.names.includes(n)).map((n) => `name added: ${n}`));
      }
      if (reasons.size === 0) reasons.add('steps-only');
    }
  }
  const ordered = CHANGE_LABELS.filter((l) => reasons.has(l));
  return { kind: ordered[0] === 'steps-only' ? 'automatic' : 'explicit', label: ordered[0], reasons: ordered, detail };
}
