// journey spec R12, Lane A A6.2: statically link a journey to the source files it depends on.
// names used by the journey -> files declaring them (data-testid / testid) -> component pair
// (X.html <-> X.ts) -> relative-import closure up to `depth` hops. No browser, no source maps.
import fs from 'node:fs';
import path from 'node:path';
import { readJourneyFile } from './journey-file.mjs';

const SCAN_EXT = new Set(['.html', '.ts', '.tsx', '.js', '.jsx', '.vue']);
const CODE_EXT = ['.ts', '.tsx', '.js', '.jsx', '.vue'];
const TESTID = /\b(?:data-)?testid\s*=\s*(?:"([^"]+)"|'([^']+)')/g;
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]*|\.{1,2})['"]/g;
const TEMPLATE_URL = /templateUrl\s*:\s*['"]([^'"]+)['"]/;

const toPosix = (p) => p.split(path.sep).join('/');
const isCode = (f) => CODE_EXT.includes(path.extname(f));

function walk(dir, out) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (SCAN_EXT.has(path.extname(e.name)) && !/\.(spec|test)\./.test(e.name)) out.push(full);
  }
  return out;
}

function buildIndex(root, scanDir) {
  const byName = new Map(); // name -> Set(abs file)
  for (const file of walk(path.join(root, scanDir), [])) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(TESTID)) {
      const n = m[1] ?? m[2];
      if (!byName.has(n)) byName.set(n, new Set());
      byName.get(n).add(file);
    }
  }
  return byName;
}

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

function resolveImport(fromFile, spec, root) {
  const base = path.resolve(path.dirname(fromFile), spec);
  const cands = [base, ...CODE_EXT.map((e) => base + e), ...CODE_EXT.map((e) => path.join(base, 'index' + e))];
  const hit = cands.find((c) => isCode(c) && isFile(c));
  if (!hit) return null;
  const rel = path.relative(root, hit);
  return rel.startsWith('..') || path.isAbsolute(rel) ? null : hit;
}

function importsOf(file, root) {
  const text = fs.readFileSync(file, 'utf8');
  const out = [];
  for (const m of text.matchAll(IMPORT)) {
    const r = resolveImport(file, m[1], root);
    if (r) out.push(r);
  }
  return out;
}

function pairsOf(file, root) {
  const dir = path.dirname(file);
  const ext = path.extname(file);
  const out = [];
  if (ext === '.html') {
    const ts = path.join(dir, path.basename(file, ext) + '.ts');
    if (isFile(ts)) out.push(ts);
  } else if (ext === '.ts') {
    const m = fs.readFileSync(file, 'utf8').match(TEMPLATE_URL);
    if (m) {
      const html = path.resolve(dir, m[1]);
      const rel = path.relative(root, html);
      if (!rel.startsWith('..') && isFile(html)) out.push(html);
    }
  }
  return out;
}

function linkNames(names, index, root, depth) {
  const linked = new Set();
  const unresolvedNames = [];
  for (const n of names) {
    const decl = index.get(n);
    if (!decl || decl.size === 0) { unresolvedNames.push(n); continue; }
    for (const f of decl) {
      linked.add(f);
      for (const p of pairsOf(f, root)) linked.add(p);
    }
  }
  let frontier = [...linked];
  for (let hop = 0; hop < depth && frontier.length; hop++) {
    const next = [];
    for (const f of frontier) {
      if (!isCode(f)) continue;
      for (const i of importsOf(f, root)) if (!linked.has(i)) { linked.add(i); next.push(i); }
    }
    frontier = next;
  }
  const files = [...linked].map((f) => toPosix(path.relative(root, f))).sort();
  return { files, unresolvedNames };
}

export function journeyFileLink({ root, scanDir, journeySource, depth = 2 }) {
  const root_ = path.resolve(root);
  const { names } = readJourneyFile(journeySource);
  return linkNames(names, buildIndex(root_, scanDir), root_, depth);
}

export function linkAllJourneys({ root, scanDir, journeysDir = 'journeys', depth = 2 }) {
  const root_ = path.resolve(root);
  const index = buildIndex(root_, scanDir);
  const journeyFiles = {};
  const unresolved = {};
  let entries = [];
  try { entries = fs.readdirSync(path.join(root_, journeysDir)).sort(); } catch { /* no journeys dir */ }
  for (const f of entries.filter((e) => /\.journey\.(ts|mjs|js)$/.test(e))) {
    const parsed = readJourneyFile(fs.readFileSync(path.join(root_, journeysDir, f), 'utf8'));
    const name = parsed.contract?.name;
    if (!name) { unresolved[f] = ['contract unreadable']; continue; }
    const r = linkNames(parsed.names, index, root_, depth);
    journeyFiles[name] = r.files;
    if (r.unresolvedNames.length) unresolved[name] = r.unresolvedNames;
  }
  return { journeyFiles, unresolved };
}
