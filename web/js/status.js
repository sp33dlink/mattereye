import { S, nkey } from "./state.js";
import { A, nodeNetwork, threadInfo } from "./model.js";
import { threadLinks, wifiInfo } from "./link.js";
import { batteryClass, batteryEst, batteryWarnings, powerInfo } from "./battery.js";
import { scheduleRender } from "./render.js";

/* ---------- sleepy devices: asleep or awake ---------- */
// The Matter server can't tell whether a sleepy device is awake right now. The page knows when the
// device last sent us something; after that it stays awake for the ICD active window, then sleeps
// again. Without ICD Management (cluster 70) a typical window of 2 s is assumed.
S.lastHeard = new Map();                             // node key -> ts of the last report from the device
const sleepTimers = new Map();
export function sleepState(n) {
  if (threadInfo(n).role !== 2) return null;
  const k = nkey(n.node_id);
  const idleS = A(n, 0, 70, 0), activeMs = A(n, 0, 70, 1), thresholdMs = A(n, 0, 70, 2);
  const known = typeof activeMs === "number" || typeof thresholdMs === "number";
  const windowMs = known ? Math.max(activeMs || 0, thresholdMs || 0) : 2000;
  const heard = S.lastHeard.get(k);
  const left = heard != null ? heard + windowMs + 500 - Date.now() : -1;   // + 0.5 s for network delay
  if (left > 0 && !sleepTimers.has(k)) sleepTimers.set(k, setTimeout(() => { sleepTimers.delete(k); scheduleRender(); }, left + 50));
  return { awake: left > 0, heard, idleS: typeof idleS === "number" ? idleS : null, windowMs, known };
}

// Link level of a device for the "Weak connection" filter: { lvl 0–4, avg (finer, for sorting), rssi }.
// null when offline or without data.
function linkLevel(n) {
  if (n.available === false) return null;
  const net = nodeNetwork(n);
  if (net.thread) {
    const lq = threadLinks(n); if (lq.lvl == null) return null;
    const rated = lq.links.filter(l => l.lvl != null), dbm = rated.filter(l => l.rssi != null);
    return { lvl: lq.lvl, avg: rated.reduce((s, l) => s + l.lvl, 0) / rated.length, rssi: dbm.length ? dbm.reduce((s, l) => s + l.rssi, 0) / dbm.length : null };
  }
  if (net.wifi) { const w = wifiInfo(n); return w.lvl == null ? null : { lvl: w.lvl, avg: w.lvl, rssi: w.rssi }; }
  return null;
}
export const isWeak = n => (linkLevel(n)?.lvl ?? 0) >= 3;            // Weak or Very weak
const isLowBattery = n => { const p = powerInfo(n); return !!(p && p.battery && ["warn", "bad"].includes(batteryClass(p))); };
// "Battery warnings" filter: a low level, or a warning about its runtime or drain (batteryWarnings)
export const hasBatteryWarning = n => { const p = powerInfo(n); return !!(p && p.battery) && (isLowBattery(n) || batteryWarnings(nkey(n.node_id), p).length > 0); };
// Sort keys: lowest remaining battery time first; worst connection first.
// A device without an estimate yet is ranked by its level: its remaining time is approximated with
// the typical drain rate (median %/day of the devices that have an estimate, else 0.3 %/day).
export function typicalDrain(nodes) {
  const rates = nodes.map(n => { const p = powerInfo(n), e = p && batteryEst(nkey(n.node_id), p); return e && e.status === "ok" ? e.perDay : null; })
    .filter(r => r > 0).sort((a, b) => a - b);
  return rates.length ? rates[Math.floor(rates.length / 2)] : 0.3;
}
export function batterySortKey(n, perDay) {
  const p = powerInfo(n), e = batteryEst(nkey(n.node_id), p);
  const pct = p.pct ?? (p.level === 2 ? 5 : p.level === 1 ? 20 : 50);
  return [e && e.status === "ok" ? e.remainingDays : pct / perDay, pct];
}
export function weakSortKey(n) { const l = linkLevel(n); return [-l.avg, l.rssi ?? 0]; }
export const byKeys = f => (a, b) => { const x = f(a), y = f(b); return x[0] - y[0] || x[1] - y[1]; };
