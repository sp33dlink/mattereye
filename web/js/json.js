

/* ---------- bigint-safe JSON (Matter has 64-bit ids) ---------- */
const BIG = "big:";
export function parseJSON(text) {
  let out = "", last = 0, inStr = false;
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i);
    if (inStr) { if (c === 92) i++; else if (c === 34) inStr = false; continue; }
    if (c === 34) { inStr = true; continue; }
    if ((c >= 48 && c <= 57) || c === 45) {
      let k = c === 45 ? i + 1 : i;
      const ds = k;
      while (k < n && text.charCodeAt(k) >= 48 && text.charCodeAt(k) <= 57) k++;
      const intLen = k - ds;
      let isFloat = false;
      if (text[k] === ".") { isFloat = true; k++; while (k < n && text.charCodeAt(k) >= 48 && text.charCodeAt(k) <= 57) k++; }
      if (text[k] === "e" || text[k] === "E") { isFloat = true; k++; if (text[k] === "+" || text[k] === "-") k++; while (k < n && text.charCodeAt(k) >= 48 && text.charCodeAt(k) <= 57) k++; }
      if (!isFloat && intLen >= 16) {
        const s = text.slice(i, k), b = BigInt(s);
        if (b > BigInt(Number.MAX_SAFE_INTEGER) || b < BigInt(Number.MIN_SAFE_INTEGER)) {
          out += text.slice(last, i) + '"' + BIG + s + '"'; last = k;
        }
      }
      i = k - 1;
    }
  }
  out += text.slice(last);
  return JSON.parse(out, (k, v) => (typeof v === "string" && v.startsWith(BIG)) ? BigInt(v.slice(BIG.length)) : v);
}
export function toJSON(v, sp) {
  const s = JSON.stringify(v, (k, x) => typeof x === "bigint" ? BIG + x.toString() : x, sp);
  return s.replace(new RegExp('"' + BIG + '(-?\\d+)"', "g"), "$1");
}
