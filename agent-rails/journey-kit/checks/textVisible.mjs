// End check: a named result element is visible, optionally containing text (R3/R4).
// { kind:'textVisible', testid:'report-done-message', text?:'Saved' }
export const kind = 'textVisible';
export async function verify({ page }, spec) {
  if (!spec.testid) return { ok: false, message: 'textVisible needs testid (the element name)' };
  const el = page.getByTestId(spec.testid);
  if (!(await el.first().isVisible().catch(() => false))) return { ok: false, message: `${spec.testid} is not visible` };
  if (spec.text != null) {
    const t = (await el.first().textContent()) ?? '';
    if (!t.includes(String(spec.text))) return { ok: false, message: `${spec.testid} shows "${t.trim().slice(0, 80)}", expected it to contain "${spec.text}"` };
  }
  return { ok: true };
}
