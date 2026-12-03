import { backend, prefs } from "./prefs.js";
import { S } from "./state.js";
import { esc, icon } from "./icons.js";
import { scheduleRender } from "./render.js";
import { tip } from "./tips.js";

/* ---------- history ---------- */
const lux = v => v <= 0 ? 0 : Math.pow(10, (v - 1) / 10000);
export const HIST = {
  "1026/0": { f: v => v / 100, unit: "°C" }, "1029/0": { f: v => v / 100, unit: "%" }, "1024/0": { f: lux, unit: "lx" },
  "1027/0": { f: v => v, unit: "hPa" }, "1028/0": { f: v => v / 10, unit: "m³/h" },
  "144/8": { f: v => v / 1000, unit: "W" }, "144/4": { f: v => v / 1000, unit: "V" }, "144/5": { f: v => v / 1000, unit: "A" },
  "145/1": { f: v => v / 1e6, unit: "kWh" }, "513/0": { f: v => v / 100, unit: "°C" }, "47/12": { f: v => v / 2, unit: "%" },
};
for (const c of [1036, 1037, 1043, 1045, 1066, 1067, 1068, 1069, 1070, 1071]) HIST[`${c}/0`] = { f: v => v, unit: "" };
const RANGES = { "6h": 6 * 36e5, "24h": 864e5, "7d": 7 * 864e5, "30d": 30 * 864e5 };
const convFor = series => (HIST[series.split("/").slice(2).join("/")] || { f: v => v }).f;
function numVal(v) {
  if (typeof v === "number") return v; if (typeof v === "bigint") return Number(v); if (typeof v === "boolean") return v ? 1 : 0;
  if (v && typeof v === "object") { const e = v["0"] ?? v.energy; if (e != null) return Number(e); }
  return null;
}
export function histBtn(series, label) {
  if (!backend) return "";
  const on = !!prefs.tracked[series];
  return `<button class="histbtn ${on ? "on" : ""}" data-act="track" data-s="${esc(series)}" data-l="${esc(label)}" title="${on ? "Stop recording history" : "Record history"}">${icon("chart")}</button>`;
}
async function fetchHist(list, range, points) {
  if (!backend || !list.length) return;
  const to = Date.now(), from = to - RANGES[range];
  for (const sr of list) { const c = S.hist.get(sr + "|" + range) || { points: [] }; c.loading = true; S.hist.set(sr + "|" + range, c); }
  try {
    const r = await (await fetch(`api/history?series=${encodeURIComponent(list.join(","))}&from=${from}&to=${to}&points=${points}`, { cache: "no-store" })).json();
    for (const sr of list) {
      const d = (r.series || {})[sr] || { points: [] };
      S.hist.set(sr + "|" + range, { at: Date.now(), from, to, prev: d.prev, points: d.points, offline: d.offline || [], bucket: r.bucket || 0, loading: false });
    }
  } catch (e) {
    for (const sr of list) { const c = S.hist.get(sr + "|" + range); if (c) { c.loading = false; c.at = Date.now(); } }
  }
  scheduleRender();
}
export function histAppend(series, raw) {
  if (!prefs.tracked[series]) return;
  const v = numVal(raw); if (v === null) return;
  const now = Date.now();
  for (const r of Object.keys(RANGES)) {
    const c = S.hist.get(series + "|" + r);
    if (c && c.points) { c.points.push([now, v, v, v]); c.to = now; c.from = now - RANGES[r]; }
  }
}
function histPoints(series, c) {
  const f = convFor(series), pts = [];
  // Only changes are stored, so every value holds until the next one (step line).
  if (c.prev) pts.push([c.from, f(c.prev[1]), f(c.prev[1]), f(c.prev[1]), "carry", c.prev[0]]);
  for (const p of c.points) if (p[0] >= c.from) pts.push([p[0], f(p[1]), f(p[2]), f(p[3])]);
  if (pts.length) { const last = pts[pts.length - 1]; if (Date.now() - last[0] > 60000) pts.push([Date.now(), last[1], last[1], last[1], "now", last[5] ?? last[0]]); }
  return pts;
}
function niceTicks(lo, hi, count = 4) {
  const span = hi - lo || 1, raw = span / count, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(st => st >= raw) || raw;
  const t0 = Math.floor(lo / step) * step, t1 = Math.ceil(hi / step - 1e-9) * step, out = [];
  for (let v = t0; v <= t1 + step * 0.001; v += step) out.push(+v.toFixed(10));
  const dec = Math.max(0, Math.min(3, -Math.floor(Math.log10(step) + 1e-9) + (step / mag === 2.5 ? 1 : 0)));
  return { ticks: out, lo: t0, hi: t1, dec };
}
// smallest visible y-range per unit, so sensor noise doesn't look like a cliff
const MIN_SPAN = { "°C": 2, "%": 4, "ppm": 100, "ppb": 50, "µg/m³": 10, "mg/m³": 0.1, "W": 10, "V": 4, "A": 0.2, "kWh": 0.2, "hPa": 4, "lx": 20, "m³/h": 1 };
const fmtNum = v => Math.abs(v) >= 1000 ? Math.round(v).toLocaleString() : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1).replace(/\.0$/, "") : (+v.toFixed(2)).toString();
const fmtTime = (t, span) => { const d = new Date(t); return span > 1.5 * 864e5 ? d.toLocaleDateString(undefined, { day: "2-digit", month: "2-digit" }) : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }); };
const chartData = new Map();
let chartSeq = 0;
function lineChartSvg(pts, from, to, unit, offline = [], bucket = 0) {
  const W = 500, H = 150, L = 40, R = 8, T = 10, B = 20;
  const id = "c" + (++chartSeq);
  let lo = Math.min(...pts.map(p => p[2])), hi = Math.max(...pts.map(p => p[3]));
  const minSpan = MIN_SPAN[unit] ?? Math.max(1e-6, Math.abs(hi) * 0.02);
  if (hi - lo < minSpan) { const mid = (hi + lo) / 2; lo = mid - minSpan / 2; hi = mid + minSpan / 2; }
  const nonNeg = Math.min(...pts.map(p => p[2])) >= 0;
  const pad = (hi - lo) * 0.06; const nt = niceTicks(nonNeg ? Math.max(0, lo - pad) : lo - pad, hi + pad, 4);
  const x = t => L + (Math.min(to, Math.max(from, t)) - from) / (to - from) * (W - L - R);
  const y = v => T + (1 - (v - nt.lo) / (nt.hi - nt.lo)) * (H - T - B);
  // step line: hold each value until the next change
  let line = `M${x(pts[0][0]).toFixed(1)},${y(pts[0][1]).toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) line += `H${x(pts[i][0]).toFixed(1)}V${y(pts[i][1]).toFixed(1)}`;
  // low–high band per time slot (only where a slot really spans several values)
  const band = pts.map((p, i) => {
    if (p[3] - p[2] <= (nt.hi - nt.lo) * 0.01) return "";
    const end = Math.min(i + 1 < pts.length ? pts[i + 1][0] : p[0], p[0] + (bucket || 0));   // a band never spans more than its time slot
    const x0 = x(p[0]), x1 = Math.max(x(end), x0 + 1.5);
    return `<rect x="${x0.toFixed(1)}" y="${y(p[3]).toFixed(1)}" width="${Math.max(1, x1 - x0).toFixed(1)}" height="${Math.max(1, y(p[2]) - y(p[3])).toFixed(1)}"/>`;
  }).join("");
  // offline areas (from the helper's connectivity log)
  const offs = (offline || []).map(([a, b]) => [Math.max(a, from), Math.min(b, to)]).filter(([a, b]) => b > a);
  const offRects = offs.map(([a, b]) => `<rect x="${x(a).toFixed(1)}" y="${T}" width="${Math.max(1.5, x(b) - x(a)).toFixed(1)}" height="${H - T - B}"/>`).join("");
  const onRanges = []; let cur = from;
  for (const [a, b] of offs.sort((p, q) => p[0] - q[0])) { if (a > cur) onRanges.push([cur, a]); cur = Math.max(cur, b); }
  if (cur < to) onRanges.push([cur, to]);
  const onRects = onRanges.map(([a, b]) => `<rect x="${(x(a) - (a === from ? 4 : 0)).toFixed(1)}" y="0" width="${(x(b) - x(a) + (a === from ? 4 : 0) + (b === to ? 4 : 0)).toFixed(1)}" height="${H}"/>`).join("");
  const offClip = offs.map(([a, b]) => `<rect x="${x(a).toFixed(1)}" y="0" width="${Math.max(1.5, x(b) - x(a)).toFixed(1)}" height="${H}"/>`).join("");
  const grid = nt.ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" stroke-width="1"/><text x="${L - 6}" y="${y(v) + 3}" text-anchor="end">${v.toLocaleString(undefined, { minimumFractionDigits: nt.dec, maximumFractionDigits: nt.dec })}</text>`).join("");
  const span = to - from;
  const xt = [0, 0.25, 0.5, 0.75, 1].map(f => from + f * span).map((t, i) => `<text x="${x(t)}" y="${H - 5}" text-anchor="${i === 0 ? "start" : i === 4 ? "end" : "middle"}">${i === 4 ? "now" : fmtTime(t, span)}</text>`).join("");
  chartData.set(id, { pts, from, to, unit, x, y, L, R, W, H, span, offs });
  const offMs = offs.reduce((sum, [a, b]) => sum + (b - a), 0);
  return `<div class="chartwrap" data-chart="${id}"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(unit)} history${offs.length ? ", device offline in red" : ""}">
    <defs><clipPath id="${id}on">${onRects}</clipPath>${offs.length ? `<clipPath id="${id}off">${offClip}</clipPath>` : ""}</defs>
    ${offs.length ? `<g fill="var(--bad)" opacity=".13">${offRects}</g>` : ""}
    ${grid}${xt}
    ${band ? `<g fill="var(--accent)" opacity=".3" clip-path="url(#${id}on)">${band}</g>` : ""}
    <path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" clip-path="url(#${id}on)"/>
    ${offs.length ? `<path d="${line}" fill="none" stroke="var(--bad)" stroke-width="2" stroke-dasharray="0.1 4.5" stroke-linecap="round" clip-path="url(#${id}off)"/>` : ""}
    <line class="xh" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--muted)" stroke-width="1" style="display:none"/>
    <circle class="xd" r="4" fill="var(--accent)" stroke="var(--panel)" stroke-width="2" style="display:none"/>
    <rect x="${L}" y="0" width="${W - L - R}" height="${H}" fill="transparent" class="hit"/>
  </svg><div class="tip"></div>
  ${offs.length ? `<div class="small" style="color:var(--bad);margin-top:2px">Offline for ${fmtDur(offMs)} in this period</div>` : ""}</div>`;
}
export function fmtDur(ms) {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 48) return r ? `${h} h ${r} min` : `${h} h`;
  return `${Math.round(h / 24 * 10) / 10} days`;
}
export function chartBlock(series, label, unit) {
  const nodeK = series.split("/")[0];
  const range = S.histRange[nodeK] || "24h";
  const key = series + "|" + range, c = S.hist.get(key);
  if (!c || (!c.loading && Date.now() - (c.at || 0) > 60000)) setTimeout(() => fetchHist([series], range, 300), 0);
  let body;
  if (!c || (c.loading && !c.points.length)) body = `<div class="small muted" style="padding:20px 0;text-align:center">Loading…</div>`;
  else {
    const pts = histPoints(series, c);
    const offline = (c.offline || []).map(([a, b]) => [a, b >= c.to - 1 ? Date.now() : b]);   // still offline → up to now
    body = pts.length >= 2 ? lineChartSvg(pts, c.from, Date.now(), unit, offline, c.bucket)
      : `<div class="small muted" style="padding:20px 0;text-align:center">Recording started — the chart fills in as the value changes.</div>`;
  }
  return `<div class="chartbox"><div class="chead"><span class="t">${esc(label)}${unit ? ` <span class="muted">(${esc(unit)})</span>` : ""}</span></div>${body}</div>`;
}
// one time-range row per device; every chart of that device follows it
export function rangeRowHtml(k) {
  if (!backend || !Object.keys(prefs.tracked).some(sr => sr.startsWith(k + "/"))) return "";
  const range = S.histRange[k] || "24h";
  const rb = r => `<button class="${r === range ? "act" : ""}" data-act="hrange" data-n="${esc(k)}" data-r="${r}">${r}</button>`;
  return `<div class="box inlinesel"><label>History</label><span class="spacer"></span><div class="seg mini">${rb("6h")}${rb("24h")}${rb("7d")}${rb("30d")}</div></div>`;
}
document.addEventListener("pointermove", ev => {
  const wrap = ev.target.closest && ev.target.closest(".chartwrap"); if (!wrap) return;
  const d = chartData.get(wrap.dataset.chart); if (!d) return;
  const svg = wrap.querySelector("svg"), r = svg.getBoundingClientRect();
  const sx = (ev.clientX - r.left) / r.width * d.W;
  const t = d.from + (sx - d.L) / (d.W - d.L - d.R) * (d.to - d.from);
  let best = d.pts[0]; for (const p of d.pts) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;   // jump to the nearest change
  const px = d.x(best[0]), py = d.y(best[1]);
  const off = d.offs.find(([a, b]) => t >= a && t <= b) || d.offs.find(([a, b]) => best[0] >= a && best[0] <= b);   // offline under the cursor
  const xh = svg.querySelector(".xh"), xd = svg.querySelector(".xd"), tip = wrap.querySelector(".tip");
  xh.setAttribute("x1", px); xh.setAttribute("x2", px); xh.style.display = "";
  xd.setAttribute("cx", px); xd.setAttribute("cy", py); xd.setAttribute("fill", off ? "var(--bad)" : "var(--accent)"); xd.style.display = "";
  const fmt = ts => new Date(ts).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit", day: d.span > 864e5 ? "2-digit" : undefined, month: d.span > 864e5 ? "2-digit" : undefined });
  const when = best[4] === "now" ? `now · unchanged since ${fmt(best[5])}` : best[4] === "carry" ? `set ${fmt(best[5])} (before this period)` : fmt(best[0]);
  const range = best[3] - best[2] > 1e-9 ? ` <span style="opacity:.7">(${fmtNum(best[2])}–${fmtNum(best[3])})</span>` : "";
  const offTxt = off ? `<br><span style="color:#ff8a8a">● offline ${fmt(off[0])} – ${off[1] >= d.to - 90000 ? "now" : fmt(off[1])}</span>` : "";
  tip.innerHTML = `<b>${fmtNum(best[1])} ${esc(d.unit)}</b>${range}<br><span style="opacity:.75">${esc(when)}</span>${offTxt}`;
  tip.style.display = "block";
  const tw = tip.offsetWidth, wr = wrap.getBoundingClientRect().width;
  tip.style.left = Math.min(Math.max(px / d.W * r.width, tw / 2 + 2), wr - tw / 2 - 2) + "px"; tip.style.top = (py / d.H * r.height - 10) + "px";
});
document.addEventListener("pointerout", ev => {
  const wrap = ev.target.closest && ev.target.closest(".chartwrap"); if (!wrap || wrap.contains(ev.relatedTarget)) return;
  wrap.querySelectorAll(".xh,.xd").forEach(e => e.style.display = "none"); const tip = wrap.querySelector(".tip"); if (tip) tip.style.display = "none";
});
