// Pre-flight core (journey spec R5/R6, Lane A A4.1): which Playwright command a scope runs, and how
// Playwright's JSON report becomes the pre-flight report the release rule reads. Pure: no browser, no API.
import { readFileSync, existsSync, readdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { linkAllJourneys } from './file-link.mjs';
import { classifyCoverage } from './coverage.mjs';
import { readJourneyFile, contractHashOf } from './journey-file.mjs';
import { describeJourney } from './journey-describe.mjs';
import { pathToFileURL } from 'node:url';
import { loadRailsConfig } from '../config.mjs';
import { hashRoutingFor } from '../site-map-s5.mjs';

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function checkName(n) {
  if (typeof n !== 'string' || !NAME.test(n)) throw new Error(`invalid journey name: ${JSON.stringify(n)}`);
  return n;
}

export function preflightArgs({ scope, journeysDir, previous }) {
  // No automatic retry (owner ruling 2026-12-05): a failure has a reason to look into; a re-run is an explicit scope 'failed'.
  const args = ['playwright', 'test', journeysDir, '--reporter=json', '--retries=0'];
  if (scope.kind === 'one') args.push(`--grep=(^| )${checkName(scope.name)}$`); // Playwright greps the space-joined title path (run ddf76f24)
  else if (scope.kind === 'failed') {
    const names = previous?.failed;
    if (!Array.isArray(names) || names.length === 0) throw new Error('nothing failed in the previous pre-flight');
    args.push(`--grep=(^| )(${names.map(checkName).join('|')})$`);
  }
  return args;
}

function* specs(suite) {
  for (const s of suite.specs || []) yield s;
  for (const child of suite.suites || []) yield* specs(child);
}

const firstLine = (r) => String(r?.error?.message ?? '').split('\n')[0].replace(/^Error: /, '');

/** The plain-words steps journey() recorded (annotation 'journey-steps'); null when the run left none. */
function stepsOf(spec) {
  for (const t of spec.tests || []) {
    const all = [...(t.annotations || []), ...(t.results || []).flatMap((r) => r.annotations || [])];
    const a = all.filter((x) => x?.type === 'journey-steps').at(-1);
    if (!a) continue;
    try { const v = JSON.parse(a.description); if (Array.isArray(v)) return v; } catch { /* unreadable: no steps */ }
  }
  return null;
}

function toJourney(spec) {
  const results = (spec.tests || []).flatMap((t) => t.results || []);
  const last = results[results.length - 1];
  // Playwright's whole-run limit stops unstarted journeys (no result / skipped) and running ones (interrupted).
  if (!last || last.status === 'skipped' || last.status === 'interrupted') {
    return { name: spec.title, file: spec.file, status: 'not-run', reason: 'not run: the pre-flight time limit was reached', durationMs: results.reduce((n, r) => n + (r.duration || 0), 0) };
  }
  const failing = results.filter((r) => r.status !== 'passed');
  let status = 'failed';
  if (last?.status === 'passed') status = failing.length ? 'flaky' : 'passed';
  const j = { name: spec.title, file: spec.file, status };
  if (status !== 'passed') j.reason = firstLine(failing[failing.length - 1]);
  j.durationMs = results.reduce((n, r) => n + (r.duration || 0), 0);
  const steps = stepsOf(spec);
  if (steps) j.steps = steps;
  return j;
}

export function toPreflightReport(playwrightJson, { version, scope }) {
  const journeys = [];
  for (const suite of playwrightJson?.suites || []) for (const s of specs(suite)) journeys.push(toJourney(s));
  const failed = journeys.filter((j) => j.status !== 'passed').map((j) => j.name);
  const clean = scope.kind === 'all' && journeys.length > 0 && failed.length === 0;
  const report = { version, scope, journeys, failed, clean };
  // Playwright's own errors (a journey file that failed to load, "No tests found") explain an empty run.
  const errs = (playwrightJson?.errors || []).map((e) => String(e?.message || e?.value || e || '').split('\n')[0].replace(/^Error: /, '')).filter(Boolean);
  if (errs.length) report.error = errs.join(' | ').slice(0, 2000);
  return report;
}

/** The files the kit runs as journeys (same set as JOURNEY_FILE). */
export const JOURNEY_GLOBS = ['**/*.journey.ts', '**/*.journey.mjs', '**/*.spec.ts'];

/** Playwright's whole-run limit: it must end the run before run_preflight.py's node kill, so the report is written. */
export const PREFLIGHT_TIME_LIMIT_MS = 40 * 60 * 1000;

/** A missing element fails its step within this, naming the locator, instead of using up the test timeout (run 0020e036). */
const ACTION_TIMEOUT_MS = 15000;
const NAVIGATION_TIMEOUT_MS = 30000;

/** '1' when the app routes by URL hash; read by journey.mjs. A broken rails.json is reported elsewhere, so read it safely here. */
export function hashRoutingEnv(root) {
  const p = path.join(root, '.colossus', 'rails.json');
  try {
    if (existsSync(p)) JSON.parse(readFileSync(p, 'utf8'));
    return hashRoutingFor(loadRailsConfig(root)) ? '1' : '0';
  } catch { return '0'; }
}

export function preflightConfig({ testDir, baseURL, outputFile }) {
  const q = JSON.stringify;
  // Playwright's default testMatch (*.spec|test.*) would skip *.journey.ts — select the kit's journey files explicitly.
  return `export default { testDir: ${q(testDir)}, testMatch: ${q(JOURNEY_GLOBS)}, retries: 0, workers: 2, timeout: 120000, globalTimeout: ${PREFLIGHT_TIME_LIMIT_MS}, reporter: [["json", { outputFile: ${q(outputFile)} }]], use: { baseURL: ${q(baseURL)}, actionTimeout: ${ACTION_TIMEOUT_MS}, navigationTimeout: ${NAVIGATION_TIMEOUT_MS}, trace: "retain-on-failure" } };\n`;
}

function defaultSpawn(cmd, args, opts) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stdout.resume();
    child.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 25 * 60 * 1000);
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, stderr: String(e) }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stderr }); });
  });
}

const JOURNEY_FILE = /\.(journey\.ts|journey\.mjs|spec\.ts)$/;

function hasJourneys(dir) {
  if (!existsSync(dir)) return false;
  return readdirSync(dir, { recursive: true }).some((f) => JOURNEY_FILE.test(String(f)));
}

// R12: files changed since the live release that no journey checks. Never throws.
export function preflightCoverage({ root, journeysDir = 'journeys', scanDir = 'src', baseRefs = [] }) {
  const fail = (error) => ({ base: null, error, covered: [], shared: [], exempt: [], uncovered: [], clean: false });
  try {
    const git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const base = baseRefs.find((r) => {
      try { git('rev-parse', '--verify', '--quiet', `${r}^{commit}`); return true; } catch { return false; }
    });
    if (!base) return fail(`no base ref found: ${baseRefs.join(',')}`);
    const changedFiles = git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean);
    const { journeyFiles } = linkAllJourneys({ root, scanDir, journeysDir });
    return { base, ...classifyCoverage({ changedFiles, journeyFiles }) };
  } catch (e) {
    return fail(String(e?.message ?? e));
  }
}

/** { contract name: { file: repo-relative journey file, contractHash } } for every journey file under testDir. */
function journeyFilesByName(root, testDir) {
  const out = {};
  for (const f of readdirSync(testDir, { recursive: true })) {
    if (!JOURNEY_FILE.test(String(f))) continue;
    const abs = path.join(testDir, String(f));
    try {
      const source = readFileSync(abs, 'utf8');
      const name = readJourneyFile(source).contract?.name;
      if (name) out[name] = { file: path.relative(root, abs).split(path.sep).join('/'), contractHash: contractHashOf(source), ...describeJourney(source) };
    } catch { /* an unreadable file keeps Playwright's location */ }
  }
  return out;
}

const PUBLIC_ROLES = new Set(['visitor', 'guest', 'public', 'anonymous']);
const roleKey = (role) => String(role).toUpperCase().replace(/[^A-Z0-9]+/g, '_');

/** The signed-in roles (upper-case keys) the journeys under journeysDir use: run_preflight.py fetches their test accounts. */
export function journeyRoles(root, journeysDir = 'journeys') {
  const testDir = path.resolve(root, journeysDir);
  const roles = new Set();
  if (!existsSync(testDir)) return [];
  for (const f of readdirSync(testDir, { recursive: true })) {
    if (!JOURNEY_FILE.test(String(f))) continue;
    try {
      const role = readJourneyFile(readFileSync(path.join(testDir, String(f)), 'utf8')).contract?.role;
      if (role && !PUBLIC_ROLES.has(String(role).toLowerCase())) roles.add(roleKey(role));
    } catch { /* unreadable file: no role */ }
  }
  return [...roles].sort();
}

/** rails.json journeys.roles.<ROLE>.signIn per role, as JSON for journey.mjs (always a JSON object; '{}' when none). */
export function signInEnv(root) {
  const p = path.join(root, '.colossus', 'rails.json');
  try {
    const roles = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8'))?.journeys?.roles ?? {} : {};
    const out = {};
    for (const [role, spec] of Object.entries(roles)) if (spec?.signIn) out[roleKey(role)] = spec.signIn;
    return JSON.stringify(out);
  } catch { return '{}'; }
}

/** rails.json journeys.loginPage (the sign-in page for form sign-in), or undefined. */
export function loginPageEnv(root) {
  const p = path.join(root, '.colossus', 'rails.json');
  try {
    const v = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8'))?.journeys?.loginPage : undefined;
    return typeof v === 'string' && v ? v : undefined;
  } catch { return undefined; }
}

export async function runPreflight({ root, journeysDir = 'journeys', scanDir, baseRefs, baseURL, version, scope, previous, spawnFn = defaultSpawn }) {
  const empty = (error) => ({ version, scope, journeys: [], failed: [], clean: false, error });
  const testDir = path.resolve(root, journeysDir);
  const withCoverage = (r) => {
    if (Array.isArray(baseRefs) && baseRefs.length) r.coverage = preflightCoverage({ root, journeysDir, scanDir, baseRefs });
    return r;
  };
  if (!hasJourneys(testDir)) return withCoverage(empty(`no journeys in ${journeysDir}`));
  const dir = mkdtempSync(path.join(os.tmpdir(), 'preflight-'));
  const config = path.join(dir, 'preflight.config.mjs');
  const outputFile = path.join(dir, 'report.json');
  writeFileSync(config, preflightConfig({ testDir, baseURL, outputFile }));
  const grep = preflightArgs({ scope, journeysDir, previous }).filter((a) => a.startsWith('--grep='));
  const args = ['playwright', 'test', '-c', config, ...grep];
  // Journeys import the kit's .mjs files, so they must load as ES modules: without a "type":"module"
  // package.json above them Playwright compiles them as CommonJS and finds no tests (run c93548de).
  const pkg = path.join(testDir, 'package.json');
  const addedPkg = !existsSync(pkg);
  if (addedPkg) writeFileSync(pkg, '{"type":"module"}\n');
  let res;
  try {
    res = await spawnFn('npx', args, { cwd: root, env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: outputFile, JOURNEY_HASH_ROUTING: hashRoutingEnv(root), JOURNEY_SIGNIN_JSON: signInEnv(root), ...(loginPageEnv(root) ? { JOURNEY_LOGIN_PAGE: loginPageEnv(root) } : {}) } });
  } finally {
    if (addedPkg) rmSync(pkg, { force: true });
  }
  let json;
  try { json = JSON.parse(readFileSync(outputFile, 'utf8')); } catch {
    return withCoverage(empty(`Playwright wrote no report (exit ${res?.code}): ${String(res?.stderr || '').slice(-500)}`));
  }
  const report = toPreflightReport(json, { version, scope });
  // Playwright files every journey under the kit's journey.mjs (where test() runs): name the journey file instead.
  const fileOf = journeyFilesByName(root, testDir);
  for (const j of report.journeys) {
    if (!fileOf[j.name]) continue;
    j.file = fileOf[j.name].file;
    j.contractHash = fileOf[j.name].contractHash;
    for (const k of ['description', 'role', 'start']) if (fileOf[j.name][k]) j[k] = fileOf[j.name][k];
  }
  if (report.journeys.length === 0) {
    report.clean = false;
    report.error = `Playwright loaded no journey from ${journeysDir} (exit ${res?.code})` + (report.error ? `: ${report.error}` : '');
  }
  return withCoverage(report);
}

function flags(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) return null;
    o[argv[i].slice(2)] = argv[i + 1];
  }
  return o;
}

async function cliRun(argv) {
  const f = flags(argv);
  let scope, previous, baseRefs;
  try {
    scope = JSON.parse(f?.scope);
    previous = f?.previous ? JSON.parse(f.previous) : undefined;
    baseRefs = f?.['base-refs'] ? JSON.parse(f['base-refs']) : undefined;
  } catch { scope = undefined; }
  if (!f || !f.root || !f['base-url'] || !f.version || !scope) {
    console.error("usage: node preflight.mjs run --root <dir> [--dir <journeysDir>] --base-url <url> --version <sha> --scope '<json>' [--previous '<json>'] [--scan-dir <dir>] [--base-refs '<json array>']");
    process.exit(2);
  }
  const report = await runPreflight({ root: f.root, journeysDir: f.dir || 'journeys', baseURL: f['base-url'], version: f.version, scope, previous, scanDir: f['scan-dir'], baseRefs });
  await writeReportAndExit(report);
}

/**
 * Print the report and exit only once stdout has taken all of it. On a pipe Node writes stdout asynchronously,
 * so console.log + process.exit cut a big report at the pipe buffer (pre-flight 05939c40: char 65422).
 */
export async function writeReportAndExit(report) {
  await new Promise((resolve, reject) => process.stdout.write(JSON.stringify(report, null, 2) + '\n', (e) => (e ? reject(e) : resolve())));
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, file, version] = process.argv.slice(2);
  if (cmd === 'run') { await cliRun(process.argv.slice(3)); }
  if (cmd === 'roles') { await writeReportAndExit(journeyRoles(file, version || 'journeys')); }
  if (cmd !== 'report' || !file || !version) {
    console.error('usage: node preflight.mjs report <pw.json> <version> | run ...');
    process.exit(2);
  }
  const pw = JSON.parse(readFileSync(file, 'utf8'));
  console.log(JSON.stringify(toPreflightReport(pw, { version, scope: { kind: 'all' } }), null, 2));
}
