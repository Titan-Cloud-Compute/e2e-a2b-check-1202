// Converter: today's JSON-steps journey (deployment_journeys row: journey_steps.py format) → a
// journey-kit journey file (journey spec S8, Lane A A3.6).
// - Never emits a text, CSS or placeholder locator. A step whose element has no name becomes
//   getByTestId(NEEDS_NAME_<n>) — an unresolvable reference the lint refuses — and is listed in
//   `needsName` with the element it points at, so the draft cannot be accepted until it is named.
// - A step kind it cannot convert (conditional steps) is listed in `unsupported`, never dropped.
const TESTID = /^\[data-testid=(["'])(.+?)\1\]$/;

const q = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
/** '<name>' placeholders become ${name} inside a template string; plain strings stay quoted. */
const val = (s) => (/<([a-z_][a-z0-9_]*)>/i.test(String(s)) ? '`' + String(s).replace(/`/g, '\\`').replace(/<([a-z_][a-z0-9_]*)>/gi, '${$1}') + '`' : q(s));
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'journey';

function describeTarget(t) {
  if (!t) return 'no target';
  if (t.by === 'text') return `the element with text "${t.value}"`;
  if (t.by === 'selector') return `the element matching ${t.value}`;
  return `${t.by} "${t.value}"`;
}

/** @returns {{ source: string, needsName: Array<{step:number, action:string, element:string}>, unsupported: Array<{step:number, action:string, why:string}>, contract: object }} */
/** opts.kitImport: where the project's journeys import the kit's journey.mjs from (default './journey-kit/journey.mjs'). */
export function convertJourney(row, { kitImport = './journey-kit/journey.mjs' } = {}) {
  const needsName = [];
  const unsupported = [];
  const lines = [];
  const saved = new Set();
  const locate = (i, action, target) => {
    const m = target?.by === 'selector' ? TESTID.exec(String(target.value).trim()) : null;
    if (target?.by === 'testid') return `page.getByTestId(${q(target.value)})`;
    if (m) return `page.getByTestId(${q(m[2])})`;
    needsName.push({ step: i, action, element: describeTarget(target) });
    return `page.getByTestId(NEEDS_NAME_${i})`;
  };
  (row.steps ?? []).forEach((s, i) => {
    const to = s.timeout_ms ? `{ timeout: ${s.timeout_ms} }` : '';
    switch (s.action) {
      case 'navigate': lines.push(`  await page.goto(${val(s.route)});`); break;
      case 'click': lines.push(`  await ${locate(i, 'click', s.target)}.click(${to});`); break;
      case 'fill': lines.push(`  await ${locate(i, 'fill', s.target)}.fill(${val(s.value)});`); break;
      case 'waitFor': lines.push(`  await ${locate(i, 'waitFor', s.target)}.waitFor(${to});`); break;
      case 'expectUrl': lines.push(`  await page.waitForURL(${q('**' + (s.target?.value ?? s.value ?? ''))}${to ? `, ${to}` : ''});`); break;
      case 'apiCall': {
        const opts = { as: s.as ?? 'session', method: s.method ?? 'GET', path: s.path, ...(s.login ? { login: s.login } : {}), ...(s.body ? { body: s.body } : {}), ...(s.pick ? { pick: s.pick } : {}) };
        const call = `await apiCall(page, ${JSON.stringify(opts).replace(/"<([a-z_][a-z0-9_]*)>"/gi, '$1').replace(/"([^"]*<[a-z_][a-z0-9_]*>[^"]*)"/gi, (_m, inner) => val(inner))})`;
        if (s.saveAs) { saved.add(s.saveAs); lines.push(`  const ${s.saveAs} = ${call};`); } else lines.push(`  ${call};`);
        break;
      }
      case 'if':
        unsupported.push({ step: i, action: 'if', why: 'conditional step: a journey takes the same path every run — make the app state certain, or split into two journeys' });
        lines.push(`  // UNSUPPORTED step ${i}: conditional (${describeTarget(s.when?.target)}) — see unsupported[]`);
        break;
      default:
        unsupported.push({ step: i, action: String(s.action), why: `step kind "${s.action}" has no journey-kit form yet` });
        lines.push(`  // UNSUPPORTED step ${i}: ${s.action}`);
    }
  });
  const ends = [];
  // The API returns camelCase rows; older exports are snake_case. Read both.
  const endRoute = row.endRoute ?? row.end_route;
  if (endRoute) ends.push({ kind: 'endsOnPage', path: endRoute });
  if (!ends.length) {
    const lastNamed = [...(row.steps ?? [])].reverse().find((s) => s.action === 'waitFor' && TESTID.test(String(s.target?.value ?? '')));
    if (lastNamed) ends.push({ kind: 'textVisible', testid: TESTID.exec(lastNamed.target.value)[2] });
  }
  const contract = {
    name: slug(row.name),
    role: row.personaRole || row.persona_role || 'visitor',
    start: row.entryRoute || row.entry_route || '/',
    ends,
    description: String(row.description || row.name || '').trim() || 'Converted journey (describe it in plain words).',
  };
  const needs = needsName.map((n) => `//   step ${n.step} (${n.action}): ${n.element}`).join('\n');
  const source = `// Converted from the JSON-steps journey "${row.name}" by journey-kit convert.mjs.
${needsName.length ? `// NEEDS A NAME — give each element a data-testid and replace NEEDS_NAME_<n> with it:\n${needs}\n` : ''}${unsupported.length ? `// UNSUPPORTED — rewrite by hand:\n${unsupported.map((u) => `//   step ${u.step}: ${u.why}`).join('\n')}\n` : ''}import { journey } from '${kitImport}';
${(row.steps ?? []).some((s) => s.action === 'apiCall') ? `import { apiCall } from '${kitImport.replace(/journey\.mjs$/, 'api.mjs')}';\n` : ''}
export const contract = ${JSON.stringify(contract, null, 2).replace(/"([a-zA-Z_]\w*)":/g, '$1:')};

journey(contract, async ({ page }) => {
${lines.join('\n')}
});
`;
  return { source, needsName, unsupported, contract };
}
