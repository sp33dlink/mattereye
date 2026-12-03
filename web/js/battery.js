import { backend } from "./prefs.js";
import { S, nkey } from "./state.js";
import { A, endpoints, has, nodeName } from "./model.js";
import { r1 } from "./describe.js";
import { esc } from "./icons.js";
import { scheduleRender } from "./render.js";

export function powerInfo(n) {
  let best = null;
  for (const ep of endpoints(n)) {
    if (!has(n, ep, 47)) continue;
    const fm = Number(A(n, ep, 47, 65532) || 0);
    const pct = A(n, ep, 47, 12), lvl = A(n, ep, 47, 14), mv = A(n, ep, 47, 11);
    const isBat = !!(fm & 2) || pct != null || lvl != null;
    const e = {
      ep, battery: isBat, wired: !!(fm & 1) && !isBat, order: Number(A(n, ep, 47, 1) ?? 99),
      pct: typeof pct === "number" ? Math.round(pct / 2) : null,
      level: typeof lvl === "number" ? lvl : null,
      voltage: typeof mv === "number" ? mv / 1000 : null,
      replace: A(n, ep, 47, 19) || A(n, ep, 47, 20) || null,
      qty: A(n, ep, 47, 25), charge: A(n, ep, 47, 26), desc: A(n, ep, 47, 2), rechargeable: !!(fm & 4),
      replaceNeeded: A(n, ep, 47, 15) === true, k: nkey(n.node_id),
    };
    if (!best || (e.battery && !best.battery) || (e.battery === best.battery && e.order < best.order)) best = e;
  }
  return best;
}
export function batteryClass(p) {
  if (!p || !p.battery) return "unk";
  if (p.level === 2 || (p.pct != null && p.pct < 15)) return "bad";
  if (p.level === 1 || (p.pct != null && p.pct < 35)) return "warn";
  if (p.pct == null && p.level == null) return "unk";
  return "ok";
}
// Battery with the percentage inside, drawn as SVG (smooth outlines). Geometry in CSS px.
// While the fill stays left of the number, the digits are solid in the battery colour. Once the fill
// reaches them, they are drawn in the track colour with a round outline in the battery colour; the
// outlines merge with each other and with the fill.
const BAT = { w: 31, h: 17.5, border: 1.5, r: 4.5, font: 11.5 };   // font = chip text size
let batDigitW = 0;
function batteryDigitWidth() {               // width of one digit in the battery font, measured once
  if (batDigitW) return batDigitW;
  const ctx = document.createElement("canvas").getContext("2d");
  ctx.font = `800 ${BAT.font}px ${getComputedStyle(document.body).fontFamily}`;
  return batDigitW = ctx.measureText("0").width || BAT.font * 0.62;
}
function batterySvg(pct, fill) {
  const { w, h, border: b, r, font } = BAT;
  const ix = b, iy = b, iw = w - 2 * b, ih = h - 2 * b, ir = r - b;   // inside of the battery
  const fw = iw * fill / 100;
  const txt = String(pct), cx = w / 2, cy = h / 2;
  const textLeft = cx - txt.length * batteryDigitWidth() / 2 + 0.2 * (txt.length - 1) / 2;
  const touches = ix + fw >= textLeft;
  return `<svg class="batsvg" width="${w + 4}" height="${h}" viewBox="0 0 ${w + 4} ${h}" aria-hidden="true">
    <rect class="b-trk" x="${b / 2}" y="${b / 2}" width="${w - b}" height="${h - b}" rx="${r - b / 2}" stroke-width="${b}"/>
    <rect class="b-c" x="${w + 1}" y="${h / 2 - 3}" width="2.6" height="6" rx="1.2"/>
    <svg x="${ix - 0.5}" y="${iy - 0.5}" width="${fw + 0.5}" height="${ih + 1}"><rect class="b-c" width="${iw + 1}" height="${ih + 1}" rx="${ir + 0.5}"/></svg>
    ${touches ? `<text class="b-goo" x="${cx}" y="${cy}" font-size="${font}" filter="url(#batGoo)">${txt}</text>` : ""}
    <text class="${touches ? "b-num-in" : "b-num-out"}" x="${cx}" y="${cy}" font-size="${font}">${txt}</text></svg>`;
}
// The battery on cards and in the device header: just the battery; with a warning (runs out within 30 days,
// drains much faster than the previous battery) the warning sits next to it in the same (tinted) chip.
export function batteryChipHtml(k, p) {
  const w = batteryWarnings(k, p);
  if (w.length)
    return `<span class="tag ${w.some(x => x.cls === "bad") ? "bad" : "warn"}" data-bk="${esc(p.k)}" data-bep="${p.ep}">${batteryHtml(p)}${esc(w.map(x => x.text).join(" · "))}</span>`;
  return `<span class="tag batchip">${batteryHtml(p)}</span>`;
}
// warn/bad when the battery runs out within 30/10 days (chip tint and the panel's Runtime)
export const runtimeClass = e => e && e.status === "ok" && e.remainingDays < 30 ? (e.remainingDays < 10 ? "bad" : "warn") : "";
// The new battery's own drain compared with the previous battery's. Shown from a 15 % difference;
// 1.5× faster or more is a warning (a faulty battery, or the device keeps waking up).
export function drainCompare(e) {
  if (!e || e.source !== "own" || !e.previous || !e.previous.perDay || !e.perDay) return null;
  const ratio = e.perDay / e.previous.perDay;
  if (Math.abs(ratio - 1) < 0.15) return null;
  const txt = ratio >= 2 ? `${r1(ratio)}× faster` : ratio <= 0.5 ? `${r1(1 / ratio)}× slower` : `${Math.abs(Math.round((ratio - 1) * 100))} % ${ratio > 1 ? "faster" : "slower"}`;
  return { ratio, txt, warn: ratio >= 1.5 };
}
// Everything worth a warning for this battery: [{ cls: "warn" | "bad", text }]
export function batteryWarnings(k, p) {
  const e = batteryEst(k, p), out = [];
  const rc = runtimeClass(e); if (rc) out.push({ cls: rc, text: `${fmtRemaining(e.remainingDays)} left` });
  const dc = drainCompare(e); if (dc && dc.warn) out.push({ cls: "warn", text: `drains ${dc.txt}` });
  return out;
}
export function batteryHtml(p, withLabel = true) {
  if (!p || !p.battery) return "";
  const c = batteryClass(p);
  const fill = p.pct != null ? Math.max(4, Math.min(100, p.pct)) : (p.level === 0 ? 80 : p.level === 1 ? 30 : p.level === 2 ? 8 : 0);
  const attrs = `class="bat ${c}" data-bk="${esc(p.k)}" data-bep="${p.ep}"`;
  if (p.pct != null) {                       // number inside the battery, like phone status bars
    return `<span ${attrs} role="img" aria-label="Battery ${p.pct}%">${batterySvg(p.pct, fill)}</span>`;
  }
  const txt = p.level === 0 ? "OK" : p.level === 1 ? "Low" : p.level === 2 ? "Critical" : "?";
  return `<span ${attrs}><span class="shell"><span class="fill" style="width:${fill}%"></span></span>${withLabel ? txt : ""}</span>`;
}

/* ---------- battery runtime (estimated by the companion server) ---------- */
S.battery = {};
export async function loadBattery() {
  if (!backend) return;
  try { S.battery = await (await fetch("api/battery", { cache: "no-store" })).json(); S.batteryAt = Date.now(); scheduleRender(); } catch (e) {}
}
export const batteryEst = (k, p) => p && S.battery[`${k}/${p.ep}/47/12`];
export function fmtRemaining(days) {
  if (days < 1.5) return "≈ 1 day";
  if (days < 14) return `≈ ${Math.round(days)} days`;
  if (days < 60) return `≈ ${Math.round(days / 7)} weeks`;
  if (days < 730) return `≈ ${Math.round(days / 30.4)} months`;
  return `≈ ${Math.round(days / 365 * 10) / 10} years`;
}
function estBasis(e) {
  if (e.source === "previous") return "based on the previous battery until this one has a week of data";
  const span = e.spanDays < 2 ? Math.round(e.spanDays * 24) + " h" : Math.round(e.spanDays) + " days";
  return e.changedAt ? `since battery change ${new Date(e.changedAt).toLocaleDateString()}` : `over ${span}`;
}
export const fmtRate = perDay => perDay * 7 >= 1 ? `−${r1(perDay * 7)} % per week` : `−${r1(perDay * 30.4)} % per month`;
const fmtDate = ts => new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
export function runtimeHtml(k, p) {
  if (!backend) return "";
  if (S.batteryAt && Date.now() - S.batteryAt > 5 * 60e3) { S.batteryAt = Date.now(); loadBattery(); }
  const e = batteryEst(k, p);
  if (!e || e.status === "none") return `<span class="muted">Collecting data…</span>`;
  if (e.status === "collecting") return `<span class="muted">Collecting data — ${e.drop > 0 ? "−" + r1(e.drop) + " %" : "no drop yet"} ${esc(estBasis(e))}. An estimate needs at least 3 days and a 2 % drop.</span>`;
  if (e.status === "steady") return `<span class="muted">No measurable drain ${esc(estBasis(e))}</span>`;
  const rc = runtimeClass(e);
  return `<b${rc ? ` style="color:var(--${rc})"` : ""}>${esc(fmtRemaining(e.remainingDays))}</b> <span class="muted">· empty around ${fmtDate(e.emptyAt)}</span>
    <div class="small muted">${fmtRate(e.perDay)} · ${esc(estBasis(e))}</div>${(dc => dc && dc.warn ? `<div class="small" style="color:var(--warn)">Drains ${dc.txt} than the previous battery</div>` : "")(drainCompare(e))}`;
}
// hover panel with everything we know about a battery
export function batteryTipHtml(k, ep) {
  const n = S.nodes.get(k), p = n && powerInfo(n); if (!p || !p.battery) return "";
  return `<div class="bt-head"><span>${esc(nodeName(n))}</span></div>${batteryBodyHtml(k)}`;
}
// Battery details (tooltip and the "Battery warnings" cards).
export function batteryBodyHtml(k) {
  const n = S.nodes.get(k); if (!n) return "";
  const p = powerInfo(n); if (!p || !p.battery) return "";
  const rows = [];
  const row = (l, v, cls) => rows.push(`<div class="k">${l}</div><div class="v" ${cls ? `style="color:var(--${cls})"` : ""}>${v}</div>`);
  row("Level", p.pct != null ? `${p.pct} %` : "—", batteryClass(p) === "ok" ? "" : batteryClass(p));
  if (p.level != null) row("Charge level", ["OK", "Warning", "Critical"][p.level] || p.level, p.level ? (p.level === 2 ? "bad" : "warn") : "");
  if (p.voltage) row("Voltage", p.voltage.toFixed(2) + " V");
  if (p.replace) row("Battery", esc(p.replace) + (p.qty > 1 ? ` × ${p.qty}` : ""));
  if (p.rechargeable) row("Charging", ["Unknown", "Charging", "Full", "Not charging"][p.charge] || "—");
  if (p.replaceNeeded) row("Replace", "Device asks for a new battery", "bad");
  const e = batteryEst(k, p);
  const est = [];
  const erow = (l, v, cls) => est.push(`<div class="k">${l}</div><div class="v" ${cls ? `style="color:var(--${cls})"` : ""}>${v}</div>`);
  if (!backend) est.push(`<div class="k"></div><div class="v muted">Runtime estimates need the companion server.</div>`);
  else if (!e || e.status === "none" || e.status === "collecting") {
    erow("Estimate", `<span class="muted">collecting data${e && e.spanDays ? ` (${e.spanDays < 2 ? Math.round(e.spanDays * 24) + " h" : Math.round(e.spanDays) + " days"}, ${e.drop > 0 ? "−" + r1(e.drop) + " %" : "no drop yet"})` : ""}</span>`);
  } else if (e.status === "steady") erow("Drain", `<span class="muted">none measurable ${esc(estBasis(e))}</span>`);
  else {
    erow("Remaining", `<b>${esc(fmtRemaining(e.remainingDays))}</b>`, runtimeClass(e));
    erow("Empty around", fmtDate(e.emptyAt));
    erow("Drain rate", `${fmtRate(e.perDay)} <span class="muted">(${r1(e.perDay)} %/day)</span>`);
    erow("Based on", e.source === "previous" ? "previous battery's drain" : `${Math.round(e.spanDays)} days of data`);
  }
  if (e && e.changedAt) erow("Battery changed", fmtDate(e.changedAt));
  if (e && e.previous) {
    const pv = e.previous;
    erow("Previous battery", [pv.lifeDays ? `lasted ${esc(fmtRemaining(pv.lifeDays).replace("≈ ", "≈"))}` : "", pv.perDay ? fmtRate(pv.perDay) : ""].filter(Boolean).join(" · ") || "<span class='muted'>no data</span>");
  }
  const dc = drainCompare(e);
  if (dc) erow("Compared", `drains ${dc.txt} than the previous one`, dc.warn ? "warn" : "");
  return `<div class="tipbody"><div class="kv">${rows.join("")}</div>${est.length ? `<div class="bt-sep"></div><div class="kv">${est.join("")}</div>` : ""}</div>`;
}
