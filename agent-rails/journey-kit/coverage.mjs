// Journey spec R12, Lane A A6.1: every file changed since the last live release must belong to a journey.
// Pure classifier: sorts changed files into covered / shared / exempt / uncovered. No dependencies.

export const EXEMPT_PATTERNS = Object.freeze([
  '**/*.md', 'docs/**',
  '**/*.spec.*', '**/*.test.*', '**/test_*.py', '**/test-*.*', '**/tests/**', '**/e2e/**',
  '**/agent-rails/**', // the platform's vendored tooling: never runs in the app
  '**/*.journey.*', 'journeys/**',
  '.github/**', '**/tsconfig*.json', '**/.eslintrc*', '**/eslint.config.*', '**/.prettierrc*',
  '**/angular.json', '**/vite.config.*', '**/playwright.config.*',
  '.colossus/**', '**/.gitignore', '**/LICENSE*',
]);

export const SHARED_PATTERNS = Object.freeze([
  '**/package.json', '**/package-lock.json', '**/pnpm-lock.yaml', '**/yarn.lock',
  '**/requirements*.txt', '**/pyproject.toml', '**/poetry.lock',
  '**/migrations/**', '**/alembic/**', '**/drizzle/**', '**/prisma/schema.prisma',
  '**/styles.css', '**/styles.scss', '**/global*.css',
  '**/app.config.ts', '**/app.routes.ts', '**/main.ts', '**/environment*.ts',
  '**/Dockerfile*', '**/docker-compose*.yml',
]);

const normalise = (p) => String(p).replace(/\\/g, '/').replace(/^(\.\/)+/, '');

const regexCache = new Map();
function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i += 1; }
    } else if (c === '*') re += '[^/]*';
    else re += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

export function globMatch(glob, path) {
  let rx = regexCache.get(glob);
  if (!rx) { rx = globToRegExp(glob); regexCache.set(glob, rx); }
  return rx.test(normalise(path));
}

const matchesAny = (patterns, file) => patterns.some((g) => globMatch(g, file));
const unique = (list) => [...new Set(list)];

export function classifyCoverage({ changedFiles = [], journeyFiles = {}, extraExempt = [], extraShared = [] } = {}) {
  const exemptGlobs = [...EXEMPT_PATTERNS, ...extraExempt];
  const sharedGlobs = [...SHARED_PATTERNS, ...extraShared];
  const journeys = Object.entries(journeyFiles).map(([name, files]) => [name, new Set((files || []).map(normalise))]);
  const out = { covered: [], shared: [], exempt: [], uncovered: [] };
  for (const file of unique(changedFiles.map(normalise))) {
    if (matchesAny(exemptGlobs, file)) { out.exempt.push(file); continue; }
    if (journeys.length > 0 && matchesAny(sharedGlobs, file)) { out.shared.push(file); continue; }
    const names = journeys.filter(([, set]) => set.has(file)).map(([name]) => name).sort();
    if (names.length > 0) out.covered.push({ file, journeys: names });
    else out.uncovered.push(file);
  }
  out.covered.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  return { ...out, clean: out.uncovered.length === 0 };
}
