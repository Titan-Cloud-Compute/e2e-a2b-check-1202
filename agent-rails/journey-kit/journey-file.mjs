// A journey file, read without running it (journey spec R2/R4, Lane A A3.3).
// - readJourneyFile(source): the contract block and the set of element names the file uses.
//   A name that cannot be resolved (template string, variable) is a problem, never skipped, so the
//   R7 comparison is never blind.
// - lintJourneyFile(source): elements are found ONLY by name (getByTestId); no skipped/only tests,
//   no conditional steps, no try/catch around steps. Each problem names the fix.
import { parseLiteral, LiteralError } from './literal.mjs';
import { validate } from './contract.mjs';
import { createHash } from 'node:crypto';

const CONTRACT_DECL = /export\s+const\s+contract\s*=\s*/;

function lineOf(src, offset) {
  return src.slice(0, offset).split('\n').length;
}

/** { contract, names: string[] (sorted, unique), problems: string[] } */
export function readJourneyFile(source) {
  const problems = [];
  let contract = null;
  const m = CONTRACT_DECL.exec(source);
  if (!m) problems.push('no contract block: add `export const contract = { name, role, start, ends, description }`');
  else {
    try {
      contract = parseLiteral(source, m.index + m[0].length).value;
      for (const p of validate(contract)) problems.push(`contract ${p}`);
    } catch (e) {
      if (!(e instanceof LiteralError)) throw e;
      problems.push(`contract block cannot be read: ${e.message}`);
      contract = null;
    }
  }
  const names = new Set();
  const re = /getByTestId\(\s*/g;
  let t;
  while ((t = re.exec(source))) {
    const at = t.index + t[0].length;
    const c = source[at];
    if (c === '"' || c === "'") {
      try { names.add(parseLiteral(source, at).value); } catch (e) { problems.push(`line ${lineOf(source, at)}: element name cannot be read: ${e.message}`); }
    } else if (c === '/') {
      problems.push(`line ${lineOf(source, at)}: element name is a pattern; use the exact name`);
    } else {
      problems.push(`line ${lineOf(source, at)}: element name is not a plain string (template or variable) and cannot be resolved; write the name itself`);
    }
  }
  return { contract, names: [...names].sort(), problems };
}

// Object keys sorted recursively, so key order in the source never changes the fingerprint.
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
  return v;
}

/** sha256 hex of a journey's contract block plus its element names (journey spec R7 approval key). */
export function contractHashOf(source) {
  const { contract, names } = readJourneyFile(source);
  const payload = JSON.stringify({ contract: canonical(contract), names: [...new Set(names)].sort() });
  return createHash('sha256').update(payload).digest('hex');
}

const LINT_RULES = [
  [/\.(locator|getByText|getByRole|getByLabel|getByPlaceholder|getByAltText|getByTitle)\s*\(|\bpage\.\$\$?\s*\(/, 'find elements only by name: use page.getByTestId(\'<element-name>\') and give the element a data-testid'],
  [/\btest\.skip\b|\btest\.fixme\b|\bxit\s*\(/, 'remove test.skip: a journey that cannot pass is retired or fixed, never skipped'],
  [/\btest\.only\b/, 'remove test.only: it silently disables every other journey'],
  [/^\s*(if|else|switch)\b|\?\s*await\b/, 'remove the conditional step: a journey takes the same path every run; split it into two journeys'],
  [/^\s*try\s*\{|\bcatch\s*\(/, 'remove try/catch around steps: a failing step must fail the journey'],
];

/** Problems as `line N: <fix>`; empty when the file follows R4 and the step rules. */
export function lintJourneyFile(source) {
  const out = [];
  const lines = source.split('\n');
  const contractStart = CONTRACT_DECL.exec(source);
  let contractEnd = -1;
  if (contractStart) {
    try { contractEnd = parseLiteral(source, contractStart.index + contractStart[0].length).end; } catch { /* reported by readJourneyFile */ }
  }
  let offset = 0;
  lines.forEach((l, i) => {
    const inContract = contractStart && offset >= contractStart.index && offset <= contractEnd;
    offset += l.length + 1;
    if (inContract || /^\s*(\/\/|\*)/.test(l)) return;
    for (const [re, fix] of LINT_RULES) if (re.test(l)) out.push(`line ${i + 1}: ${fix}`);
  });
  for (const p of readJourneyFile(source).problems.filter((p) => /element name/.test(p))) out.push(p);
  return out;
}
