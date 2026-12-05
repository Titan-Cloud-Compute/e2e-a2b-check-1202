// agent-rails site-map: journey spec S5 fields (Lane A A1.2) — hash-routing navigation and the
// per-page element list (name, label, action-or-result, including rendered elements with NO name).
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

/** S5 element output is on only for apps that opted into journeys (rails.json has a `journeys` key). */
export const s5Enabled = (cfg) => cfg?.journeys != null;

/**
 * Whether the app routes by URL hash (#/login). rails.json `hashRouting` wins; otherwise an
 * angular-routes app is hash-routed when its app.config.ts / main.ts calls withHashLocation().
 * Navigating a hash-routed app by PATH renders its home page for every route, so every page in
 * the map silently became the landing page (bulgaria-ai, 59 pages with identical actions).
 */
export function hashRoutingFor(cfg) {
  if (typeof cfg.hashRouting === 'boolean') return cfg.hashRouting;
  if (cfg.routeStyle !== 'angular-routes') return false;
  const dirs = [cfg.appDir, cfg.routesFile && path.dirname(cfg.routesFile)].filter(Boolean);
  for (const dir of dirs) {
    for (const f of ['app.config.ts', '../main.ts', 'app.module.ts']) {
      const p = path.join(cfg.root, dir, f);
      if (existsSync(p) && /\b(withHashLocation\s*\(|useHash\s*:\s*true)/.test(readFileSync(p, 'utf8'))) return true;
    }
  }
  return false;
}

/** The URL the crawler opens for a route (`:param` segments become 'demo'). */
export function navUrlFor(base, url, hash) {
  const route = url.replace(/:[\w]+/g, 'demo');
  return hash ? `${base}/#${route}` : `${base}${route}`;
}

/** CSS selector for every element the S5 list considers: anything actionable, and anything named. */
export const ELEMENT_SELECTOR = 'button, a[href], input:not([type=hidden]), select, textarea, '
  + '[role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=switch], [data-testid]';

/**
 * Runs IN THE BROWSER via page.$$eval(ELEMENT_SELECTOR, scanElements): must stay self-contained.
 * Returns [{ name, label, kind }] — name = data-testid or null (unnamed), kind = action | result.
 */
export function scanElements(els) {
  const ACTION_TAGS = ['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA'];
  const ACTION_ROLES = ['button', 'link', 'tab', 'menuitem', 'checkbox', 'switch'];
  const out = [];
  for (const e of els) {
    const role = e.getAttribute('role');
    const isAction = ACTION_TAGS.includes(e.tagName) || ACTION_ROLES.includes(role);
    const named = e.getAttribute('data-testid');
    const label = (e.getAttribute('aria-label') || (e.textContent || '').replace(/\s+/g, ' ')
      || e.getAttribute('placeholder') || e.getAttribute('title') || '').trim().slice(0, 80);
    out.push({ name: named || null, label, kind: isAction ? 'action' : 'result' });
  }
  return out;
}

/** Stable order: named elements by name, then unnamed by label; duplicates of a name collapse. */
export function normaliseElements(list) {
  const seen = new Set();
  const named = [];
  const unnamed = [];
  for (const el of list) {
    if (el.name) {
      if (seen.has(el.name)) continue;
      seen.add(el.name);
      named.push(el);
    } else if (el.kind === 'action') {
      unnamed.push(el);
    }
  }
  named.sort((a, b) => a.name.localeCompare(b.name));
  unnamed.sort((a, b) => a.label.localeCompare(b.label));
  return [...named, ...unnamed];
}
