// Journey contract block (journey spec R2, S2). contract.schema.json is the ONE definition; this file
// only interprets the small JSON-Schema subset it uses, so the runner, checks, report and API agree.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CONTRACT_SCHEMA = JSON.parse(readFileSync(path.join(HERE, 'contract.schema.json'), 'utf8'));

const typeOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);

/** Returns a list of problems, each naming the field ("ends[0].kind: must be one of …"). */
export function validate(value, schema = CONTRACT_SCHEMA, at = '') {
  const where = at || '(contract)';
  if (schema.type && typeOf(value) !== schema.type) return [`${where}: must be ${schema.type}`];
  const out = [];
  if (schema.enum && !schema.enum.includes(value)) out.push(`${where}: must be one of ${schema.enum.join(', ')}`);
  if (typeof value === 'string') {
    if (schema.minLength && value.length < schema.minLength) out.push(`${where}: must be at least ${schema.minLength} characters`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) out.push(`${where}: must match ${schema.pattern}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems && value.length < schema.minItems) out.push(`${where}: needs at least ${schema.minItems} item(s)`);
    if (schema.items) value.forEach((v, i) => out.push(...validate(v, schema.items, `${at}[${i}]`)));
  }
  if (typeOf(value) === 'object') {
    for (const k of schema.required ?? []) if (!(k in value)) out.push(`${at ? at + '.' : ''}${k}: is required`);
    for (const [k, v] of Object.entries(value)) {
      const sub = schema.properties?.[k];
      if (sub) out.push(...validate(v, sub, at ? `${at}.${k}` : k));
      else if (schema.additionalProperties === false) out.push(`${at ? at + '.' : ''}${k}: is not a contract field`);
    }
  }
  return out;
}

/** Throws one error listing every problem; returns the contract unchanged when valid. */
export function parseContract(value) {
  const problems = validate(value);
  if (problems.length) throw new Error(`invalid journey contract:\n  - ${problems.join('\n  - ')}`);
  // Schema defaults (screen → desktop) are applied on a copy; the caller's object is not changed.
  const out = { ...value };
  for (const [k, sub] of Object.entries(CONTRACT_SCHEMA.properties)) if (!(k in out) && 'default' in sub) out[k] = sub.default;
  return out;
}
