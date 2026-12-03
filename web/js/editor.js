import { prefs, savePrefs } from "./prefs.js";
import { S, nkey } from "./state.js";
import { A, nodeName } from "./model.js";
import { esc, icon } from "./icons.js";
import { DEVICE_ICONS, TYPE_OF_CAT, TYPE_SECTIONS, nodeSummary, render } from "./render.js";
import { renderDrawer } from "./drawer.js";
import { nodeOf } from "./commands.js";
import { openModal } from "./layers.js";

/* ---------- room editor ---------- */
const ROOM_ICONS = [["home", "House"], ["sofa", "Living"], ["tv", "TV"], ["dining", "Dining"], ["kitchen", "Kitchen"], ["bed", "Bedroom"], ["kids", "Kids"],
  ["bath", "Bath"], ["shower", "Shower"], ["office", "Office"], ["hall", "Hallway"], ["stairs", "Stairs"], ["wardrobe", "Wardrobe"], ["laundry", "Laundry"],
  ["basement", "Basement"], ["roof", "Attic"], ["garage", "Garage"], ["workshop", "Workshop"], ["gym", "Gym"], ["utility", "Utility"], ["garden", "Garden"], ["terrace", "Terrace"]];
// Device dialog (click the name in the device panel): name, type and icon. All three are stored only in
// this viewer (settings in the companion server's database), never on the device.
const autoNodeName = n => { const l = A(n, 0, 40, 5); return l && String(l).trim() ? String(l).trim() : A(n, 0, 40, 3) ? String(A(n, 0, 40, 3)) : `Node ${nkey(n.node_id)}`; };
export function openDevice(k, focusName = true) {
  const n = nodeOf(k); if (!n) return;
  const cat = nodeSummary(n).cat, auto = TYPE_OF_CAT[cat] || "other", ic = prefs.nodeIcon[k];
  openModal(`<h2>Device</h2>
    <div class="row" style="margin-top:10px"><input class="txt" style="flex:1" id="devname" value="${esc(nodeName(n))}" data-act="devname" data-n="${k}"></div>
    <p class="small muted" style="margin:6px 0 0">Name, type and icon are stored only in this viewer. An empty name uses the device's own: ${esc(autoNodeName(n))}.</p>
    <div class="small muted" style="margin-top:14px">Type</div>
    <div class="row" style="margin-top:6px"><select class="sel" data-act="devtype" data-n="${k}"><option value="">Automatic (${esc(TYPE_SECTIONS.find(t => t[0] === auto)[1])})</option>
      ${TYPE_SECTIONS.map(([key, label]) => `<option value="${key}" ${prefs.nodeType[k] === key ? "selected" : ""}>${esc(label)}</option>`).join("")}</select></div>
    <div class="small muted" style="margin-top:14px">Icon</div>
    <div class="icongrid"><button class="${ic ? "" : "act"}" data-act="devicon" data-n="${k}" data-i="">${icon(cat)}Automatic</button>
      ${DEVICE_ICONS.map(([key, l]) => `<button class="${ic === key ? "act" : ""}" data-act="devicon" data-n="${k}" data-i="${key}">${icon(key)}${l}</button>`).join("")}</div>
    <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn primary" data-act="modalclose">Done</button></div>`);
  if (focusName) { const i = document.getElementById("devname"); i.focus(); i.select(); }   // type right away
}
export function saveDevName(k, value) {
  const n = nodeOf(k); if (!n) return;
  const v = value.trim();
  if (!v || v === autoNodeName(n)) delete prefs.aliases[k]; else prefs.aliases[k] = v;
  savePrefs(); render(); renderDrawer();
}
export function openRoom(id) {
  const r = prefs.rooms.find(x => x.id === id); if (!r) return;
  const cnt = Object.values(prefs.nodeRoom).filter(x => x === id).length + prefs.groups.filter(g => g.room === id).length;
  const del = S.confirm === "rdel:" + id;
  openModal(`<h2>Room</h2>
    <div class="row" style="margin-top:10px"><input class="txt" style="flex:1" value="${esc(r.name)}" data-act="roomname2" data-r="${r.id}"></div>
    <div class="small muted" style="margin-top:14px">Icon</div>
    <div class="icongrid">${ROOM_ICONS.map(([k, l]) => `<button class="${(r.icon || "home") === k ? "act" : ""}" data-act="roomicon" data-r="${r.id}" data-i="${k}">${icon(k)}${l}</button>`).join("")}</div>
    <div class="row" style="justify-content:space-between;margin-top:16px">
      <button class="btn danger" data-act="${del ? "roomdel2" : "roomdelask"}" data-r="${r.id}">${del ? `Delete — ${cnt} item${cnt === 1 ? "" : "s"} move to “No room”` : "Delete room"}</button>
      <button class="btn primary" data-act="modalclose">Done</button>
    </div>`);
}
document.addEventListener("click", ev => {
  const t = ev.target.closest('[data-act="roomdelask"]'); if (!t) return;
  S.confirm = "rdel:" + t.dataset.r; openRoom(t.dataset.r);
});
export function openHistInfo() {
  const isFile = location.protocol === "file:";
  openModal(`<h2>History is off</h2>
    <p>History charts, the chart icons and the offline log come from the companion server (<span class="mono">matter-viewer-server.mjs</span>).
    ${isFile ? "This page was opened as a file, so it can't reach it." : "This page could not reach it."}</p>
    ${S.companionUp ? `<p><b>The companion server is running.</b> Open the viewer through it:</p>
        <p><a class="btn primary" href="http://localhost:5581/">Open http://localhost:5581</a></p>`
      : `<p>Start it in Terminal (it also starts the Matter server):</p>
         <pre class="mono" style="background:var(--panel2);padding:10px;border-radius:8px;white-space:pre-wrap">cd ~/matter-viewer && node matter-viewer-server.mjs --matter</pre>
         <p>…then open <a href="http://localhost:5581/">http://localhost:5581</a>. Bookmark that address instead of the file.</p>`}
    <div class="row" style="justify-content:flex-end"><button class="btn" data-act="modalclose">Close</button></div>`);
}
