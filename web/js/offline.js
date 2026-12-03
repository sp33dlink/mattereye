import { backend } from "./prefs.js";
import { S } from "./state.js";
import { nodeNetwork } from "./model.js";
import { esc, icon } from "./icons.js";
import { scheduleRender } from "./render.js";
import { renderDrawer } from "./drawer.js";
import { fmtDur } from "./chart.js";

/* ---------- offline ---------- */
export async function loadAvail() {
  if (!backend) return;
  try { S.avail = await (await fetch("api/avail", { cache: "no-store" })).json(); scheduleRender(); } catch (e) {}
}
// { since, drops7, drops, spanDays } — since falls back to when this page saw the device go offline.
export function offlineInfo(k) {
  const a = S.avail[k] || {}, n = S.nodes.get(k);
  const since = a.since ?? (n && n.available === false ? S.offSince.get(k) ?? null : null);
  return { since, drops7: a.drops7 || 0, drops: a.drops || 0, spanDays: a.first ? (Date.now() - a.first) / 864e5 : null };
}
export function fmtSince(ts) {                                   // 14:03 · Mon 14:03 · 28.11.
  const d = new Date(ts), now = new Date(), hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return hm;
  if (Date.now() - ts < 6 * 864e5) return d.toLocaleDateString([], { weekday: "short" }) + " " + hm;
  return d.toLocaleDateString([], { day: "2-digit", month: "2-digit" });
}
function dropsText(o) {                                   // "3 drops in 7 days · 5 in 30 days"
  if (o.spanDays == null) return "none recorded";
  const days = d => { const r = Math.max(1, Math.ceil(d)); return `${r} day${r === 1 ? "" : "s"}`; };
  const pl = c => `${c} drop${c === 1 ? "" : "s"}`;
  if (o.spanDays <= 7) return `${pl(o.drops)} in ${days(o.spanDays)}`;
  return `${pl(o.drops7)} in 7 days · ${o.drops} in ${days(o.spanDays)}`;
}
export function offlineChipHtml(k) {
  return `<span class="tag bad" data-nt="offline" data-nk="${esc(k)}"><span class="sdot" style="background:var(--bad)"></span>Offline</span>`;
}
// Outage details (tooltip of the Offline chip and the "Offline" cards).
export function offlineBodyHtml(k) {
  const n = S.nodes.get(k); if (!n) return "";
  const o = offlineInfo(k), net = nodeNetwork(n), rows = [];
  const row = (l, v) => rows.push(`<div class="k">${l}</div><div class="v">${v}</div>`);
  row("Offline since", o.since ? `${new Date(o.since).toLocaleString([], { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} <span class="muted">(${fmtDur(Date.now() - o.since)})</span>` : `<span class="muted">unknown</span>`);
  row("Drops", backend ? dropsText(o) : `<span class="muted">needs the companion server</span>`);
  if (net.thread || net.wifi) row("Connection", `<span class="tipicon">${icon(net.thread ? "thread" : "wifi")}</span>${net.thread ? "Thread" : "Wi-Fi"}`);
  return `<div class="tipbody"><div class="kv">${rows.join("")}</div></div>`;
}

/* ---------- connectivity log (from the companion server) ---------- */
export function connLogHtml(k) {
  if (!backend) return "";
  const c = S.logs.get(k);
  if (!c || Date.now() - c.at > 60000) {
    if (!c || !c.loading) {
      S.logs.set(k, Object.assign(c || { rows: [] }, { loading: true }));
      fetch(`api/log?node=${encodeURIComponent(k)}&limit=40`, { cache: "no-store" }).then(r => r.json())
        .then(rows => { S.logs.set(k, { at: Date.now(), rows, loading: false }); renderDrawer(); })
        .catch(() => S.logs.set(k, { at: Date.now(), rows: [], loading: false }));
    }
  }
  const rows = (c && c.rows) || [];
  const offs = rows.filter(r => r.kind === "offline" && Date.now() - r.ts < 7 * 864e5).length;
  const label = { offline: "Went offline", online: "Back online", added: "Added", removed: "Removed" };
  return `<div class="box"><h3>Connectivity<span class="spacer"></span>${rows.length ? `<span class="small ${offs ? "" : "muted"}" ${offs ? 'style="color:var(--warn)"' : ""}>${offs} drop${offs === 1 ? "" : "s"} in 7 days</span>` : ""}</h3>
    ${rows.length ? rows.slice(0, 8).map(r => `<div class="evrow"><span class="sdot" style="background:var(--${r.kind === "offline" ? "bad" : r.kind === "online" ? "ok" : "off"})"></span><span style="flex:1">${label[r.kind] || esc(r.kind)}</span><span class="muted">${new Date(r.ts).toLocaleString(undefined, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span></div>`).join("")
      : `<p class="small muted" style="margin:0">No connection drops recorded since the companion server started.</p>`}
  </div>`;
}
