// End check: the journey ends on a given page (journey spec R3). { kind:'endsOnPage', path:'/reports' }
// Hash routes count: '#/reports' ends on '/reports'.
export const kind = 'endsOnPage';
export function verify({ page }, spec) {
  const u = new URL(page.url());
  const hashPath = u.hash.startsWith('#/') ? u.hash.slice(1).split('?')[0] : null;
  const at = hashPath ?? u.pathname;
  const want = String(spec.path ?? '');
  return at === want ? { ok: true } : { ok: false, message: `ended on ${at}, expected ${want}` };
}
