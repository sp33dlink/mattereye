import { S, nkey } from "./state.js";
import { A, ROLE, ROLE_SHORT, nodeName, nodeNetwork, threadInfo, toHex } from "./model.js";
import { sleepState } from "./status.js";
import { ago, r1 } from "./describe.js";
import { esc, icon } from "./icons.js";
import { buildGraph, signal } from "./graph.js";

/* ---------- link quality (Wi-Fi signal, Thread links) ---------- */
// Link quality in five steps: 0 best … 4 worst (null = no data). Wi-Fi needs a stronger signal than
// Thread for the same quality, so each has its own dBm scale. Chips name only levels 2–4.
export const THREAD_SCALE = [-65, -72, -79, -86];           // dBm lower bounds of levels 0–3
const WIFI_SCALE = [-60, -67, -72, -78];
export const SIG_NAME = ["Excellent", "Good", "Medium", "Weak", "Very weak"];
const SIG_CHIP = ["", "", "Medium", "Weak", "Weak"];
const SIG_VAR = ["--ok", "--okwarn", "--warn", "--warnbad", "--bad"];
export const sigColor = lvl => lvl == null ? "var(--off)" : `var(${SIG_VAR[lvl]})`;
export const rssiLevel = (rssi, scale) => { const i = scale.findIndex(t => rssi >= t); return i < 0 ? 4 : i; };
const scaleHtml = scale => {
  const m = v => String(v).replace("-", "−");
  return SIG_NAME.map((name, i) => `<span style="color:${sigColor(i)}">${name}</span> ${i < 4 ? "≥ " : "&lt; "}${m(scale[Math.min(i, 3)])}`).join(" · ") + " dBm";
};
export function wifiInfo(n) {
  const rssi = A(n, 0, 54, 4);
  const r = typeof rssi === "number" && rssi < 0 ? rssi : null;
  return { rssi: r, lvl: r != null ? rssiLevel(r, WIFI_SCALE) : null, channel: A(n, 0, 54, 3),
    version: A(n, 0, 54, 2), security: A(n, 0, 54, 1), bssid: A(n, 0, 54, 0) };
}
// The Thread graph is built once per render pass and shared by all cards.
let graphMemo = null;
function graphNow() {
  if (!graphMemo) { graphMemo = buildGraph(); queueMicrotask(() => { graphMemo = null; }); }
  return graphMemo;
}
// All links of a Thread device (from both sides' neighbor/route tables), merged into one level:
// the average of the links' levels, rounded.
export function threadLinks(n) {
  const g = graphNow(), id = "n" + nkey(n.node_id);
  const links = g.edges.filter(e => e.a === id || e.b === id).map(e => {
    const o = g.nodes.get(e.a === id ? e.b : e.a);
    const off = !!(o && o.node && o.node.available === false);
    return { name: o ? o.label : "?", rssi: e.rssi, lqi: e.lqi, lvl: off ? null : signal(e.rssi, e.lqi), off };
  }).sort((a, b) => a.off - b.off || (a.lvl ?? 9) - (b.lvl ?? 9) || (b.rssi ?? -200) - (a.rssi ?? -200));
  const rated = links.filter(l => l.lvl != null);             // links to offline devices don't count
  const lvl = rated.length ? Math.round(rated.reduce((s, l) => s + l.lvl, 0) / rated.length) : null;
  return { links, rated: rated.length, lvl };
}

// The network chip on cards and in the device header: Thread shows the role, Wi-Fi only the icon;
// the link quality is named only when it is Medium or worse. Hover shows linkTipHtml().
export function linkTagHtml(n, k, full) {
  const net = nodeNetwork(n), off = n.available === false;
  const quality = lvl => lvl != null && SIG_CHIP[lvl] ? `<span style="color:${sigColor(lvl)}">${SIG_CHIP[lvl]}</span>` : "";
  if (net.thread) {
    const ti = threadInfo(n), q = off ? "" : quality(threadLinks(n).lvl), sl = off ? null : sleepState(n);
    const role = ti.role != null ? (full ? ROLE[ti.role] : ROLE_SHORT[ti.role] || "Thread") : "Thread";
    const zz = sl ? `<span class="sleep ${sl.awake ? "awake" : ""}">${icon(sl.awake ? "sun" : "moon")}</span>` : "";
    return `<span class="tag info" data-nt="thread" data-nk="${esc(k)}" aria-label="Thread">${icon("thread")}${esc(role)}${zz}${q ? " · " + q : ""}</span>`;
  }
  if (net.wifi) {
    const q = off ? "" : quality(wifiInfo(n).lvl);
    return `<span class="tag info" data-nt="wifi" data-nk="${esc(k)}" aria-label="Wi-Fi">${icon("wifi")}${q || "&#8203;"}</span>`;   // zero-width space keeps the chip's text height
  }
  return "";
}
const WIFI_VERSION = ["802.11a", "802.11b", "802.11g", "802.11n (Wi-Fi 4)", "802.11ac (Wi-Fi 5)", "802.11ax (Wi-Fi 6)", "802.11ah"];
const WIFI_SECURITY = ["Unspecified", "Open", "WEP", "WPA", "WPA2", "WPA3"];
const fmtSecs = s => s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${r1(s / 3600)} h`;
const TIP_LINKS = 5;                                  // links listed before "Show all"
export function linkTipHtml(k, kind, all = false) {
  const n = S.nodes.get(k); if (!n) return "";
  return `<div class="bt-head"><span>${esc(nodeName(n))}</span></div>${linkBodyHtml(k, kind, all, "data-tipall")}`;
}
// Connection details (tooltip and the "Weak connection" cards). moreAttr marks the "Show all" button.
export function linkBodyHtml(k, kind, all, moreAttr, scale = true) {
  const n = S.nodes.get(k); if (!n) return "";
  const off = n.available === false;
  const rows = [], more = [];
  const row = (arr, l, v, color) => arr.push(`<div class="k">${l}</div><div class="v" ${color ? `style="color:${color}"` : ""}>${v}</div>`);
  if (kind === "wifi") {
    const w = wifiInfo(n);
    row(rows, "Connection", `<span class="tipicon">${icon("wifi")}</span>Wi-Fi`);
    row(rows, "Signal", w.rssi != null ? `${w.rssi} dBm · ${SIG_NAME[w.lvl]}` : "—", w.rssi != null ? sigColor(w.lvl) : "");
    if (typeof w.channel === "number") row(rows, "Channel", `${w.channel} · ${w.channel <= 14 ? "2.4" : "5"} GHz`);
    if (WIFI_VERSION[w.version]) row(rows, "Standard", WIFI_VERSION[w.version]);
    if (WIFI_SECURITY[w.security]) row(rows, "Security", WIFI_SECURITY[w.security]);
    const mac = toHex(w.bssid, 12); if (mac) row(rows, "Access point", mac.slice(-12).match(/../g).join(":"));
    if (scale) more.push(`<div class="tipwide small muted">${scaleHtml(WIFI_SCALE)}</div>`);
  } else {
    const ti = threadInfo(n), lq = threadLinks(n), sl = off ? null : sleepState(n);
    row(rows, "Connection", `<span class="tipicon">${icon("thread")}</span>Thread`);
    if (ti.role != null) row(rows, "Role", ROLE[ti.role]);
    if (sl) {
      const heard = sl.heard != null ? `last heard ${ago(sl.heard)}` : "not heard since this page opened";
      row(rows, "Now", sl.awake ? `<span class="tipicon sleep awake">${icon("sun")}</span>Awake` : `<span class="tipicon sleep">${icon("moon")}</span>Asleep · ${heard}`);
      if (sl.idleS != null) row(rows, "Wakes up", `at least every ${fmtSecs(sl.idleS)}`);
      row(rows, "Stays awake", `${sl.known ? "" : "about "}${r1(sl.windowMs / 1000)} s after activity`);
    }
    if (ti.name) row(rows, "Network", esc(ti.name));
    if (typeof ti.channel === "number") row(rows, "Channel", ti.channel);
    if (lq.lvl != null) row(rows, "Link quality", `${SIG_NAME[lq.lvl]} <span class="muted">(${lq.rated === 1 ? "1 link" : `average of ${lq.rated} links`})</span>`, sigColor(lq.lvl));
    if (lq.links.length) {
      // links to offline devices only appear under "Show all", in red
      const shown = all ? lq.links : lq.links.filter(l => !l.off).slice(0, TIP_LINKS);
      for (const l of shown) l.off
        ? more.push(`<div class="k" style="color:var(--bad)"><span class="tipicon" style="color:var(--bad)">${icon("thread")}</span>${esc(l.name)}</div><div class="v" style="color:var(--bad)">Offline</div>`)
        : row(more, `<span class="tipicon">${icon("thread")}</span>${esc(l.name)}`,
          l.rssi != null ? `${l.rssi} dBm` : l.lqi != null ? `LQI ${l.lqi}` : "no data", l.lvl != null ? sigColor(l.lvl) : "var(--muted)");
      if (!all && lq.links.length > shown.length) more.push(`<button class="tipmore" ${moreAttr} data-n="${esc(k)}">Show all ${lq.links.length} links</button>`);
      if (scale) more.push(`<div class="tipwide small muted" style="margin-top:4px">${scaleHtml(THREAD_SCALE)}</div>`);
    } else more.push(`<div class="tipwide muted">No link data yet. Some devices, sleepy ones especially, report their neighbors slowly.</div>`);
  }
  if (off) rows.unshift(`<div class="tipwide" style="color:var(--bad)">Offline · last known values</div>`);
  return `<div class="tipbody"><div class="kv">${rows.join("")}</div>${more.length ? `<div class="bt-sep"></div><div class="kv">${more.join("")}</div>` : ""}</div>`;
}
