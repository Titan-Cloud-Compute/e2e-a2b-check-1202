// End check: a file was downloaded during the journey (R3). { kind:'fileDownloaded', name?:'report.pdf' }
export const kind = 'fileDownloaded';
export function prepare(ctx) {
  ctx.downloads = [];
  ctx.page.on('download', (d) => ctx.downloads.push(d.suggestedFilename()));
}
export function verify(ctx, spec) {
  if (!ctx.downloads.length) return { ok: false, message: 'no file was downloaded' };
  if (spec.name && !ctx.downloads.includes(spec.name)) return { ok: false, message: `downloaded ${ctx.downloads.join(', ')}, expected ${spec.name}` };
  return { ok: true };
}
