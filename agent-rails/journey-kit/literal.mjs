// A safe reader for plain JavaScript object literals (journey spec R2 / A3.3): objects, arrays,
// quoted strings, numbers, true/false/null, unquoted keys, comments and trailing commas. Anything
// else (a variable, a template string, a call, a spread) is refused with its position, so a value
// the platform cannot resolve is never guessed. Nothing is executed.
export class LiteralError extends Error {}

export function parseLiteral(src, start = 0) {
  let i = start;
  const fail = (msg) => { throw new LiteralError(`${msg} at offset ${i}`); };
  const ws = () => {
    for (;;) {
      if (/\s/.test(src[i] ?? '')) { i++; continue; }
      if (src.startsWith('//', i)) { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (src.startsWith('/*', i)) { const e = src.indexOf('*/', i + 2); if (e < 0) fail('unclosed comment'); i = e + 2; continue; }
      return;
    }
  };
  const str = () => {
    const q = src[i++];
    let out = '';
    while (i < src.length && src[i] !== q) {
      if (src[i] === '\n') fail('unterminated string');
      if (src[i] === '\\') { const c = src[++i]; out += ({ n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"' })[c] ?? fail(`unsupported escape \\${c}`); i++; continue; }
      out += src[i++];
    }
    if (src[i] !== q) fail('unterminated string');
    i++;
    return out;
  };
  const value = () => {
    ws();
    const c = src[i];
    if (c === '{') {
      i++; const o = {};
      for (;;) {
        ws();
        if (src[i] === '}') { i++; return o; }
        let key;
        if (src[i] === '"' || src[i] === "'") key = str();
        else { const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i)); if (!m) fail('expected a key'); key = m[0]; i += key.length; }
        ws(); if (src[i] !== ':') fail(`expected ":" after ${key} (shorthand and spreads are not resolvable)`); i++;
        o[key] = value(); ws();
        if (src[i] === ',') { i++; continue; }
        if (src[i] === '}') { i++; return o; }
        fail('expected "," or "}"');
      }
    }
    if (c === '[') {
      i++; const a = [];
      for (;;) {
        ws();
        if (src[i] === ']') { i++; return a; }
        a.push(value()); ws();
        if (src[i] === ',') { i++; continue; }
        if (src[i] === ']') { i++; return a; }
        fail('expected "," or "]"');
      }
    }
    if (c === '"' || c === "'") return str();
    if (c === '`') fail('template strings cannot be resolved; use a plain quoted string');
    const num = /^-?\d+(\.\d+)?/.exec(src.slice(i));
    if (num) { i += num[0].length; return Number(num[0]); }
    for (const [w, v] of [['true', true], ['false', false], ['null', null]]) {
      if (src.startsWith(w, i) && !/[\w$]/.test(src[i + w.length] ?? '')) { i += w.length; return v; }
    }
    const id = /^[A-Za-z_$][\w$.]*/.exec(src.slice(i));
    fail(id ? `"${id[0]}" is a variable or expression and cannot be resolved; write the value itself` : 'unexpected character');
  };
  const v = value();
  return { value: v, end: i };
}
