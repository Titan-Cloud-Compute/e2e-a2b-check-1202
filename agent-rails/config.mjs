/** Root + per-app config resolution shared by every platform rail. */
import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';

/** `--root <dir>` (default cwd). Exits 2 on a missing argument. */
export function parseRoot(argv = process.argv.slice(2)) {
  const i = argv.indexOf('--root');
  if (i === -1) return process.cwd();
  const given = argv[i + 1];
  if (!given || given.startsWith('--')) { console.error('Error: --root requires a path argument.'); process.exit(2); }
  return path.resolve(process.cwd(), given);
}

const DEFAULTS = {
  basePath: '', siteId: null, appDir: null, scanDir: null, styleTokenDir: null,
  outDir: 'out', buildCommand: ['npx', 'next', 'build'], e2eDir: 'e2e',
  selectorBaseline: '.colossus/selector-baseline.json',
  styleTokenBaseline: '.colossus/style-token-baseline.json',
  routeStyle: 'next-app-router',
  routesFile: null,
  apiPrefix: '/api/v1', // where the app's API lives; the hermetic mock answers only under it
};

function firstExisting(root, cands) { return cands.find((c) => existsSync(path.join(root, c))); }

/** Read <root>/.colossus/rails.json (optional) over DEFAULTS; resolve the nulls from the tree. */
export function loadRailsConfig(root) {
  let file = {};
  const p = path.join(root, '.colossus', 'rails.json');
  if (existsSync(p)) {
    try { file = JSON.parse(readFileSync(p, 'utf8')); }
    catch (e) { console.error(`rails.json: ${e.message}`); process.exit(2); }
  }
  const cfg = { ...DEFAULTS, ...file, root };
  cfg.siteId ??= path.basename(root);
  cfg.appDir ??= firstExisting(root, ['src/app', 'app']) ?? 'src/app';
  cfg.scanDir ??= firstExisting(root, ['src', 'app']) ?? 'src';
  cfg.styleTokenDir ??= cfg.scanDir;
  if (cfg.routeStyle !== 'next-app-router') deriveSpaBuild(cfg, file);
  return cfg;
}

/** Resolve a config-relative path against the app root. */
export function resolveIn(cfg, rel) { return path.isAbsolute(rel) ? rel : path.join(cfg.root, rel); }

/** For SPA route styles, derive buildCommand/outDir from the app's package (angular.json outputPath) unless rails.json set them. */
export function deriveSpaBuild(cfg, file) {
  if (file.buildCommand !== undefined && file.outDir !== undefined) return;
  const root = path.resolve(cfg.root);
  let dir = path.resolve(cfg.routesFile ? path.dirname(resolveIn(cfg, cfg.routesFile)) : root);
  let pkgDir = root;
  for (;;) {
    if (existsSync(path.join(dir, 'package.json'))) { pkgDir = dir; break; }
    if (dir === root || dir === path.dirname(dir)) break;
    dir = path.dirname(dir);
  }
  const rel = path.relative(root, pkgDir);
  if (file.buildCommand === undefined) cfg.buildCommand = rel ? ['npm', '--prefix', rel, 'run', 'build'] : ['npm', 'run', 'build'];
  if (file.outDir !== undefined) return;
  let out = null;
  const ng = path.join(pkgDir, 'angular.json');
  if (existsSync(ng)) {
    try {
      const build = Object.values(JSON.parse(readFileSync(ng, 'utf8')).projects ?? {})[0]?.architect?.build;
      let op = build?.options?.outputPath;
      if (op && typeof op === 'object') op = op.base;
      if (typeof op === 'string') out = String(build.builder ?? '').endsWith(':application') ? path.join(op, 'browser') : op;
    } catch {}
  }
  out ??= ['dist', 'build'].find((d) => existsSync(path.join(pkgDir, d)) && statSync(path.join(pkgDir, d)).isDirectory()) ?? 'dist';
  cfg.outDir = path.join(rel, out);
}
