// The journey runner (journey spec R2/R3, Lane A A3.2). A journey file calls
//   journey(contract, async ({ page }) => { …steps… })
// The runner validates the contract, opens the start page, runs the steps, then runs EVERY end check
// from the contract block — nobody hand-writes them. runJourney is the library form (used by tests
// and by the pre-flight runner); journey() registers it as a Playwright test.
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseContract } from './contract.mjs';
import { checkFor } from './checks/index.mjs';
import { recordingPage } from './journey-steps.mjs';

/** The start page URL: <base>/#<start> on a hash-routed app (Angular withHashLocation), else <start> on <base>. */
export function startUrl(start, baseURL, hashRouting) {
  if (!baseURL) return hashRouting ? `/#${start}` : start;
  return hashRouting ? `${baseURL.replace(/\/+$/, '')}/#${start}` : new URL(start, baseURL).toString();
}

/** Set by the pre-flight runner from rails.json / the app's router config (run 0020e036). */
const hashRoutingFromEnv = () => process.env.JOURNEY_HASH_ROUTING === '1';

/** Roles that open the site signed out. */
const PUBLIC_ROLES = new Set(['visitor', 'guest', 'public', 'anonymous']);
const roleKey = (role) => String(role).toUpperCase().replace(/[^A-Z0-9]+/g, '_');
const pickPath = (obj, p) => String(p).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

/**
 * Sign the page in as `role` for real (run 6c85cea5: roles were never applied, so signed-in journeys ran as a guest).
 * The pre-flight passes JOURNEY_SIGNIN_JSON (rails.json journeys.roles.<ROLE>.signIn: { login, storage }) and the role's
 * test account (JOURNEY_<ROLE>_EMAIL / _PASSWORD, from the platform's demo credentials). The login runs on page.request,
 * so session cookies land in the browser; `storage` maps localStorage keys to 'token' or 'body.<path>' of the response.
 */
/** Signs in like a person: fills the app's sign-in page with the provisioned account. */
async function signInByForm(page, key, { email, password, baseURL, env }) {
  const loginPage = env.JOURNEY_LOGIN_PAGE || '/login';
  await page.goto(startUrl(loginPage, baseURL, env.JOURNEY_HASH_ROUTING === '1'));
  const emailField = page.locator('input[type=email], input[name*=email i], input[autocomplete=username], input[id*=email i]').first();
  const passwordField = page.locator('input[type=password]').first();
  if ((await emailField.count()) === 0 || (await passwordField.count()) === 0) {
    throw new Error(`role ${key} cannot sign in: no email or password field on the sign-in page ${loginPage} (set JOURNEY_LOGIN_PAGE via rails.json journeys.loginPage, or journeys.roles.${key}.signIn)`);
  }
  await emailField.fill(email);
  await passwordField.fill(password);
  await passwordField.press('Enter');
  const isLoginUrl = (u) => u.pathname.endsWith(loginPage) || u.hash.replace(/^#/, '').endsWith(loginPage);
  try {
    await page.waitForURL((u) => !isLoginUrl(u), { timeout: 15000 });
  } catch {
    throw new Error(`role ${key} sign-in failed: still on the sign-in page ${loginPage} after submitting the provisioned account`);
  }
}

export async function signInForRole(page, role, { baseURL, env = process.env } = {}) {
  if (!role || PUBLIC_ROLES.has(String(role).toLowerCase())) return;
  // Only the pre-flight sets JOURNEY_SIGNIN_JSON (always, '{}' when none); local/hermetic runs keep their own setup.
  if (env.JOURNEY_SIGNIN_JSON === undefined) return;
  const key = roleKey(role);
  let signIns = {};
  try { signIns = env.JOURNEY_SIGNIN_JSON ? JSON.parse(env.JOURNEY_SIGNIN_JSON) : {}; } catch { signIns = {}; }
  const cfg = signIns[key] ?? signIns[role];
  const email = env[`JOURNEY_${key}_EMAIL`];
  const password = env[`JOURNEY_${key}_PASSWORD`];
  if (!email || !password) throw new Error(`role ${key} has no test account: JOURNEY_${key}_EMAIL / JOURNEY_${key}_PASSWORD are not set (add a ${key} demo credential for the test site; .colossus/rails.json journeys.roles.${key}.signIn is optional)`);
  if (!cfg?.login) return signInByForm(page, key, { email, password, baseURL, env });
  const url = new URL(cfg.login, baseURL || page.url()).toString();
  const res = await page.request.fetch(url, { method: 'POST', data: { email, password } });
  const text = await res.text();
  if (!res.ok()) throw new Error(`sign-in as ${key} at ${cfg.login} returned ${res.status()}: ${String(text).slice(0, 200)}`);
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  const token = body && (body.accessToken || body.token || body.access_token);
  const entries = {};
  for (const [k, expr] of Object.entries(cfg.storage ?? {})) {
    const v = expr === 'token' ? token : pickPath({ body }, expr);
    if (v !== undefined && v !== null) entries[k] = typeof v === 'string' ? v : JSON.stringify(v);
  }
  if (Object.keys(entries).length) {
    await page.addInitScript((e) => { for (const [k, v] of Object.entries(e)) window.localStorage.setItem(k, v); }, entries);
  }
}

/** @returns {Promise<{passed:boolean, failedStep?:string, results:Array<{kind:string, ok:boolean, message?:string}>}>} */
export async function runJourney(page, contract, steps, { baseURL } = {}) {
  const c = parseContract(contract);
  const checks = c.ends.map((spec) => ({ spec, plugin: checkFor(spec.kind) }));
  const ctx = { page, contract: c };
  for (const { spec, plugin } of checks) if (plugin.prepare) await plugin.prepare(ctx, spec);
  if (c.screen === 'phone') await page.setViewportSize({ width: 390, height: 844 });
  await signInForRole(page, c.role, { baseURL });
  await page.goto(startUrl(c.start, baseURL, hashRoutingFromEnv()));
  // The steps in the words a person sees, for the owner's release check (owner 2026-12-02).
  const log = [{ text: `Opens the page ${c.start}`, ok: true }];
  try {
    await steps({ page: recordingPage(page, log), contract: c });
  } catch (e) {
    return { passed: false, failedStep: String(e?.message ?? e).split('\n')[0], pageUrl: pageUrlOf(page), steps: log, results: [] };
  }
  const results = [];
  for (const { spec, plugin } of checks) {
    const r = await plugin.verify(ctx, spec);
    results.push({ kind: spec.kind, ok: !!r.ok, ...(r.message ? { message: r.message } : {}) });
  }
  const passed = results.every((r) => r.ok);
  return passed ? { passed, steps: log, results } : { passed, pageUrl: pageUrlOf(page), steps: log, results };
}

/** The page address at failure, so a redirect reads differently from a missing element (run e782f024). */
function pageUrlOf(page) {
  try { return String(page.url?.() ?? ''); } catch { return ''; }
}

/** The one-line reason a failed journey reports: what failed, and the page it was on. */
export function failureReason(name, r) {
  const why = r.failedStep ? `step failed: ${r.failedStep}` : r.results.filter((x) => !x.ok).map((x) => `${x.kind}: ${x.message}`).join('; ');
  return `journey ${name} failed — ${why}${r.pageUrl ? ` (page: ${r.pageUrl})` : ''}`;
}

/** Registers the journey as a Playwright test, synchronously while the file loads (Playwright's rule).
 *  @playwright/test is resolved from the project (cwd), where the journeys run. */
export function journey(contract, steps) {
  const { test } = createRequire(path.join(process.cwd(), 'package.json'))('@playwright/test');
  const c = parseContract(contract);
  test(c.name, async ({ page, baseURL }) => {
    const r = await runJourney(page, c, steps, { baseURL });
    // The pre-flight report reads the steps from this annotation (Playwright JSON reporter: tests[].annotations).
    test.info().annotations.push({ type: 'journey-steps', description: JSON.stringify(r.steps ?? []) });
    if (!r.passed) throw new Error(failureReason(c.name, r));
  });
}
