import { S } from "./state.js";
import { toast } from "./layers.js";

/* ============================================================
   Threadwatch — a local UI for the Open Home Foundation
   Matter(.js) Server WebSocket API (default ws://localhost:5580/ws)
   ============================================================ */

/* ---------- preferences (localStorage, best effort) ---------- */
const PREF_KEY = "matterViewer.prefs.v1";
export const prefs = (() => {
  let p = {};
  try { p = JSON.parse(localStorage.getItem(PREF_KEY) || "{}"); } catch (e) {}
  return Object.assign({ wsUrl: "", vis: {}, aliases: {}, raw: {}, rooms: [], groups: [], nodeRoom: {}, tracked: {}, groupBy: "room", cardHide: {}, cmdTimeout: 5, nodeTimeout: {}, nodeIcon: {}, nodeType: {}, colorPresets: [] }, p);
})();
// Settings shared with the companion server (if the page was opened through it)
const SHARED_KEYS = ["vis", "aliases", "rooms", "groups", "nodeRoom", "tracked", "groupBy", "order", "cardHide", "keepDays", "cmdTimeout", "nodeTimeout", "nodeIcon", "nodeType", "colorPresets", "updateCheck"];
export let backend = null, saveTimer = null;
export function setBackend(b) { backend = b; }
export function applyTheme() {
  const t = prefs.theme, root = document.documentElement;
  if (t === "light" || t === "dark") root.dataset.theme = t; else delete root.dataset.theme;
}
export async function refreshStatus() { if (backend) { try { backend = await (await fetch("api/status", { cache: "no-store" })).json(); } catch (e) {} } }
export function savePrefs() {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {}
  if (!backend) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const body = {}; for (const k of SHARED_KEYS) body[k] = prefs[k];
    fetch("api/config", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then(r => { if (!r.ok) throw new Error(r.status); })
      .catch(() => toast("Could not save settings to the companion server", true));
  }, 250);
}
export async function initBackend() {
  if (!location.protocol.startsWith("http") || location.port === "5580") {
    // opened as a file: check whether the companion is running so we can point there
    try { await fetch("http://localhost:5581/api/status", { mode: "no-cors", cache: "no-store" }); S.companionUp = true; } catch (e) {}
    return;
  }
  try {
    const st = await fetch("api/status", { cache: "no-store" });
    if (!st.ok) return;
    backend = await st.json();
    const cfg = await (await fetch("api/config", { cache: "no-store" })).json();
    if (!cfg || !Object.keys(cfg).length) savePrefs();          // first run: move this browser's settings to the server
    else for (const k of SHARED_KEYS) if (cfg[k] !== undefined) prefs[k] = cfg[k];
    if (!prefs.cardHide || typeof prefs.cardHide !== "object") prefs.cardHide = {};
    for (const key of ["nodeTimeout", "nodeIcon", "nodeType"]) if (!prefs[key] || typeof prefs[key] !== "object") prefs[key] = {};
    if (!Array.isArray(prefs.colorPresets)) prefs.colorPresets = [];
  } catch (e) { backend = null; }
}
export function defaultWsUrl() {
  const q = new URLSearchParams(location.search).get("ws");
  if (q) return q;
  // opened through the helper: use its Matter server, through the helper's /ws proxy (works from other devices too)
  if (backend && backend.matterWs) return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
  if (prefs.wsUrl) return prefs.wsUrl;
  if (location.protocol.startsWith("http") && location.port === "5580") return `ws://${location.host}/ws`;
  return "ws://localhost:5580/ws";
}
