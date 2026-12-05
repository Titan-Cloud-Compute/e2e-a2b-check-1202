// End check: the app made a given API call during the journey and got the expected status (R3).
// { kind:'apiResult', path:'/api/reports', method?:'GET', status?:200 }  (status defaults to any 2xx)
export const kind = 'apiResult';
export function prepare(ctx) {
  ctx.responses = [];
  ctx.page.on('response', (r) => ctx.responses.push({ url: r.url(), method: r.request().method(), status: r.status() }));
}
export function verify(ctx, spec) {
  const method = String(spec.method ?? 'GET').toUpperCase();
  const seen = ctx.responses.filter((r) => new URL(r.url).pathname === spec.path && r.method === method);
  if (!seen.length) return { ok: false, message: `no ${method} ${spec.path} call was made` };
  const good = seen.some((r) => (spec.status != null ? r.status === Number(spec.status) : r.status >= 200 && r.status < 300));
  return good ? { ok: true } : { ok: false, message: `${method} ${spec.path} returned ${seen.map((r) => r.status).join(', ')}, expected ${spec.status ?? '2xx'}` };
}
