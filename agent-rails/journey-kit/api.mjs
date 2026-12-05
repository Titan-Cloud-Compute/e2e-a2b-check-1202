// apiCall: the journey-kit form of a JSON-steps "apiCall" step (journey spec A3.6). Sets up app state
// through the app's own API, e.g. an ADMIN creates a sign-up code the journey then types in.
//   await apiCall(page, { as: 'session' | '<ROLE>', method, path, login?, body?, pick? })
// as 'session' uses the browser's own session (page.request). Any other role signs in on a SEPARATE
// request context, so the browser stays signed in as the journey's own role. The role's test account
// comes from the runner's environment (JOURNEY_<ROLE>_EMAIL / JOURNEY_<ROLE>_PASSWORD), never from
// the journey file. Returns the JSON body, or the dotted `pick` field of it.
import { createRequire } from 'node:module';
import path from 'node:path';

const roleKey = (as) => String(as).toUpperCase().replace(/[^A-Z0-9]+/g, '_');
const pickPath = (obj, p) => String(p).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

function defaultNewContext(opts) {
  const { request } = createRequire(path.join(process.cwd(), 'package.json'))('@playwright/test');
  return request.newContext(opts);
}

async function send(req, method, url, body, headers) {
  const res = await req.fetch(url, { method, headers, ...(body !== undefined ? { data: body } : {}) });
  const text = await res.text();
  let json;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  if (!res.ok()) throw new Error(`apiCall ${method} ${url} returned ${res.status()}: ${String(text).slice(0, 200)}`);
  return json;
}

export async function apiCall(page, { as = 'session', method = 'GET', path: apiPath, login, body, pick } = {}, { env = process.env, newContext = defaultNewContext } = {}) {
  if (!apiPath) throw new Error('apiCall needs a path');
  const origin = new URL(page.url()).origin;
  const url = new URL(apiPath, origin).toString();
  let out;
  if (as === 'session') {
    out = await send(page.request, method, url, body, {});
  } else {
    const key = roleKey(as);
    const email = env[`JOURNEY_${key}_EMAIL`];
    const password = env[`JOURNEY_${key}_PASSWORD`];
    if (!email || !password) throw new Error(`apiCall as ${as} needs JOURNEY_${key}_EMAIL and JOURNEY_${key}_PASSWORD on the runner (a test account, never a real person)`);
    if (!login) throw new Error(`apiCall as ${as} needs a login path`);
    const ctx = await newContext({ baseURL: origin });
    try {
      const auth = await send(ctx, 'POST', new URL(login, origin).toString(), { email, password }, {});
      const token = auth && (auth.accessToken || auth.token || auth.access_token);
      out = await send(ctx, method, url, body, token ? { authorization: `Bearer ${token}` } : {});
    } finally {
      await ctx.dispose?.();
    }
  }
  return pick ? pickPath(out, pick) : out;
}
