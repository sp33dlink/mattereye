import { prefs, savePrefs } from "./prefs.js";
import { S } from "./state.js";
import { nodeName } from "./model.js";
import { itemName, overviewItems, render } from "./render.js";
import { nodeOf } from "./commands.js";
import { toast } from "./layers.js";
import { groupById, roomName } from "./rooms.js";

/* ---------- manual order (drag & drop) ---------- */
// prefs.order holds item ids ("<nodeId>" or "g:<groupId>") in dashboard order. Items not in it yet
// (new devices, new groups) come after all ordered ones, in the order they were added.
export function orderedItems(all) {
  const items = overviewItems(all);
  if (!Array.isArray(prefs.order)) {
    if (!S.nodes.size) return items;
    // first run: keep the familiar alphabetical layout as the starting point
    prefs.order = items.slice().sort((a, b) => itemName(a).localeCompare(itemName(b))).map(it => it.id);
    savePrefs();
  }
  const idx = new Map(prefs.order.map((id, i) => [id, i]));
  const late = it => it.kind === "node" ? Number(it.n.node_id) : 1e15 + prefs.groups.indexOf(it.g);
  return items.sort((a, b) => {
    const ia = idx.has(a.id) ? idx.get(a.id) : Infinity, ib = idx.has(b.id) ? idx.get(b.id) : Infinity;
    return ia !== ib ? ia - ib : late(a) - late(b);
  });
}
function clearDropMarks() {
  document.querySelectorAll(".drop-before,.drop-after,.drop-into,.room-before,.room-after").forEach(e => e.classList.remove("drop-before", "drop-after", "drop-into", "room-before", "room-after"));
}
function dropTarget(ev) {
  const sec = ev.target.closest && ev.target.closest(".sec");
  if (!sec) return null;
  if (S.drag.kind === "room") {
    if (!prefs.rooms.some(r => r.id === sec.dataset.sec)) return null;
    const r = sec.getBoundingClientRect();
    return { sec, after: ev.clientY > r.top + r.height / 2 };
  }
  const card = ev.target.closest(".card");
  if (card && card.dataset.item === S.drag.id) return null;
  if (card) {
    const r = card.getBoundingClientRect();
    return { sec, card, after: ev.clientX > r.left + r.width / 2 };
  }
  return { sec };
}
document.addEventListener("dragstart", ev => {
  if (S.selecting) return;
  const head = ev.target.closest && ev.target.closest(".sechead[draggable=true]");
  const card = !head && ev.target.closest && ev.target.closest(".card[draggable=true]");
  if (!head && !card) return;
  S.drag = head ? { kind: "room", id: head.dataset.r } : { kind: "item", id: card.dataset.item };
  ev.dataTransfer.effectAllowed = "move";
  ev.dataTransfer.setData("text/plain", S.drag.id);
  requestAnimationFrame(() => (head ? head.closest(".sec") : card).classList.add(head ? "dragging-room" : "dragging"));
});
document.addEventListener("dragover", ev => {
  if (!S.drag) return;
  const t = dropTarget(ev);
  clearDropMarks();
  if (!t) return;
  ev.preventDefault();
  ev.dataTransfer.dropEffect = "move";
  if (S.drag.kind === "room") t.sec.classList.add(t.after ? "room-after" : "room-before");
  else if (t.card) t.card.classList.add(t.after ? "drop-after" : "drop-before");
  else t.sec.classList.add("drop-into");
});
document.addEventListener("drop", ev => {
  if (!S.drag) return;
  ev.preventDefault();
  const t = dropTarget(ev), d = S.drag;
  if (t && d.kind === "room") {
    const moving = prefs.rooms.find(r => r.id === d.id);
    if (moving && t.sec.dataset.sec !== d.id) {
      prefs.rooms = prefs.rooms.filter(r => r !== moving);
      const i = prefs.rooms.findIndex(r => r.id === t.sec.dataset.sec);
      prefs.rooms.splice(t.after ? i + 1 : i, 0, moving);
      savePrefs();
    }
  } else if (t && d.kind === "item") {
    // 1) position: rebuild the full order (hidden/filtered items keep their places)
    const ids = orderedItems(true).map(it => it.id).filter(id => id !== d.id);
    let at;
    if (t.card) { at = ids.indexOf(t.card.dataset.item); if (t.after) at++; }
    else {                                              // dropped on a section's empty space → end of that section
      const inSec = [...t.sec.querySelectorAll(".card")].map(c => c.dataset.item).filter(id => id !== d.id);
      at = inSec.length ? ids.indexOf(inSec[inSec.length - 1]) + 1 : ids.length;
    }
    ids.splice(at < 0 ? ids.length : at, 0, d.id);
    prefs.order = ids;
    // 2) dropped into another room → move it there
    if (prefs.groupBy === "room") {
      const key = t.sec.dataset.sec;
      const room = prefs.rooms.some(r => r.id === key) ? key : "";
      if (d.id.startsWith("g:")) { const g = groupById(d.id.slice(2)); if (g && (g.room || "") !== room) { g.room = room; toast(`${g.name} → ${roomName(room) || "no room"}`); } }
      else if ((prefs.nodeRoom[d.id] || "") !== room && roomName(room) !== roomName(prefs.nodeRoom[d.id])) {
        if (room) prefs.nodeRoom[d.id] = room; else delete prefs.nodeRoom[d.id];
        const n = nodeOf(d.id); if (n) toast(`${nodeName(n)} → ${roomName(room) || "no room"}`);
      }
    }
    savePrefs();
  }
  endDrag();
});
document.addEventListener("dragend", endDrag);
function endDrag() {
  if (!S.drag) return;
  S.drag = null; clearDropMarks();
  document.querySelectorAll(".dragging,.dragging-room").forEach(e => e.classList.remove("dragging", "dragging-room"));
  S.renderAfterDrag = false; render();
}
