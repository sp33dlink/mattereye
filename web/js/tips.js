import { S } from "./state.js";
import { nodeName } from "./model.js";
import { linkTipHtml } from "./link.js";
import { fmtSince, offlineBodyHtml, offlineInfo } from "./offline.js";
import { batteryTipHtml } from "./battery.js";
import { esc, icon } from "./icons.js";
import { layerClosed, layerOpened } from "./layers.js";
import { groupById, groupState } from "./rooms.js";
import { fmtDur } from "./chart.js";

// Hover panel for battery and network chips. It is interactive ("Show all" links), so it stays open
// while the mouse moves from the chip onto it and closes shortly after the mouse leaves both.
export const tip = document.getElementById("battip");
// Hover shows the tooltip; a click on it (or on its chip) pins it. A pinned tooltip has a × in its top
// corner and stays until ×, Escape, Back or a click elsewhere.
export const TIP = { key: null, src: null, all: false, hide: null, pinned: false };
function tipHtml() {
  const d = TIP.src;
  if (d.nt === "goffline") {                                // group: its offline members and since when
    const g = groupById(d.nk); if (!g) return "";
    const off = groupState(g).members.filter(m => m.n && m.n.available === false);
    const rows = off.map(m => { const o = offlineInfo(m.k); return `<div class="k" style="color:var(--text)">${esc(nodeName(m.n))}</div><div class="v">${o.since ? `since ${fmtSince(o.since)} <span class="muted">(${fmtDur(Date.now() - o.since)})</span>` : `<span class="muted">since unknown</span>`}</div>`; });
    return `<div class="bt-head"><span>${esc(g.name)}</span><span class="small muted">${off.length} of ${groupState(g).members.length} offline</span></div><div class="tipbody"><div class="kv">${rows.join("")}</div></div>`;
  }
  if (d.nt === "offline") { const n = S.nodes.get(d.nk); return n ? `<div class="bt-head"><span>${esc(nodeName(n))}</span></div>${offlineBodyHtml(d.nk)}` : ""; }
  return d.nt ? linkTipHtml(d.nk, d.nt, TIP.all) : batteryTipHtml(d.bk, Number(d.bep));
}
function placeTip(anchor) {
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  if (anchor) {
    const r = anchor.getBoundingClientRect();
    tip.style.left = Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), innerWidth - tw - 8) + "px";
    let top = r.bottom + 8; if (top + th > innerHeight - 8) top = r.top - th - 8;
    tip.style.top = Math.max(8, top) + "px";
  } else {                                            // content changed in place: keep it on screen
    const top = parseFloat(tip.style.top) || 8;
    if (top + th > innerHeight - 8) tip.style.top = Math.max(8, innerHeight - th - 8) + "px";
  }
}
function keepTip() { clearTimeout(TIP.hide); TIP.hide = null; }
export function hideTip() {
  keepTip(); tip.style.display = "none"; TIP.key = null; TIP.all = false;
  if (TIP.pinned) { TIP.pinned = false; layerClosed(); }
}
function fillTip() {                                     // (re)draw the content; pinned tooltips get the ×
  tip.innerHTML = tipHtml();
  if (TIP.pinned) tip.querySelector(".bt-head")?.insertAdjacentHTML("beforeend", `<button class="tipx" data-tipclose aria-label="Close">${icon("x")}</button>`);
}
function showTip(b) {                                    // b = the chip
  const key = b.dataset.nt ? `${b.dataset.nt}/${b.dataset.nk}` : `bat/${b.dataset.bk}/${b.dataset.bep}`;
  if (key === TIP.key && tip.style.display === "block") return;     // same chip (cards re-render often)
  TIP.key = key; TIP.src = { ...b.dataset }; TIP.all = false;
  if (!tipHtml()) { hideTip(); return; }
  fillTip(); tip.style.display = "block"; placeTip(b);
}
function pinTip() { if (!TIP.pinned) { TIP.pinned = true; layerOpened(); fillTip(); placeTip(null); } }
document.addEventListener("mouseover", ev => {
  if (TIP.pinned) return;                                // a pinned tooltip ignores hovering
  if (tip.contains(ev.target)) { keepTip(); return; }
  const b = ev.target.closest && ev.target.closest("[data-bk],[data-nt]");
  if (!b) { if (TIP.key && !TIP.hide) TIP.hide = setTimeout(hideTip, 300); return; }
  keepTip(); showTip(b);
});
// A click on a chip pins its tooltip (instead of opening the card; on phones this is how tooltips open).
// A click anywhere else closes a pinned tooltip.
document.addEventListener("click", ev => {
  if (tip.contains(ev.target)) return;
  const b = ev.target.closest("[data-bk],[data-nt]");
  if (b) {
    ev.preventDefault(); ev.stopPropagation(); keepTip();
    if (TIP.pinned) { const was = TIP.key; TIP.pinned = false; showTip(b); TIP.pinned = true; if (TIP.key !== was) { fillTip(); placeTip(b); } }
    else { showTip(b); pinTip(); }
    return;
  }
  if (TIP.pinned) hideTip();
}, true);
tip.addEventListener("click", ev => {
  ev.stopPropagation();
  if (ev.target.closest("[data-tipclose]")) { hideTip(); return; }
  if (ev.target.closest("[data-tipall]")) { TIP.all = true; fillTip(); placeTip(null); }
  pinTip();                                             // any click on the tooltip keeps it open
});
document.addEventListener("scroll", ev => { if (!TIP.pinned && !tip.contains(ev.target)) hideTip(); }, true);
