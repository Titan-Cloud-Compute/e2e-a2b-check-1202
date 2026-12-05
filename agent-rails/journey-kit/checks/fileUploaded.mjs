// End check: a named file input holds an uploaded file (R3). { kind:'fileUploaded', testid:'report-upload-input', name?:'a.csv' }
export const kind = 'fileUploaded';
export async function verify({ page }, spec) {
  if (!spec.testid) return { ok: false, message: 'fileUploaded needs testid (the element name)' };
  const names = await page.getByTestId(spec.testid).first().evaluate((el) => Array.from(el.files ?? []).map((f) => f.name)).catch(() => null);
  if (names == null) return { ok: false, message: `${spec.testid} is not a file input on the page` };
  if (!names.length) return { ok: false, message: `${spec.testid} holds no file` };
  if (spec.name && !names.includes(spec.name)) return { ok: false, message: `${spec.testid} holds ${names.join(', ')}, expected ${spec.name}` };
  return { ok: true };
}
