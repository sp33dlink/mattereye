import { backend, defaultWsUrl, prefs, refreshStatus, setBackend } from "./prefs.js";
import { toJSON } from "./json.js";
import { S, nkey } from "./state.js";
import { send } from "./ws.js";
import { A } from "./model.js";
import { esc } from "./icons.js";
import { scheduleRender } from "./render.js";
import { renderDrawer } from "./drawer.js";
import { PK } from "./color.js";
import { TIP, hideTip } from "./tips.js";

/* ---------- modals ---------- */
// Text dialog in the page's style, like the room dialog (the browser's prompt() isn't available everywhere).
// Resolves with the text, or null when cancelled. Opens above any modal that is already showing.
export function askText(title, value = "", hint = "") {
  return new Promise(resolve => {
    const el = document.createElement("div"); el.className = "modal open"; el.style.zIndex = 70;
    el.innerHTML = `<div class="mbox" style="width:min(420px,94vw)"><h2>${esc(title)}</h2>${hint ? `<p class="small muted" style="margin:0">${esc(hint)}</p>` : ""}
      <div class="row" style="margin-top:10px"><input class="txt" style="flex:1" value="${esc(value)}"></div>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-ask="0">Cancel</button><button class="btn primary" data-ask="1">OK</button></div></div>`;
    document.body.appendChild(el);
    const inp = el.querySelector("input"); inp.focus(); inp.select();
    const done = ok => { el.remove(); resolve(ok ? inp.value : null); };
    el.addEventListener("click", ev => { ev.stopPropagation(); const b = ev.target.closest("[data-ask]"); if (b) done(b.dataset.ask === "1"); else if (ev.target === el) done(false); });
    el.addEventListener("keydown", ev => { ev.stopPropagation(); if (ev.key === "Enter") done(true); if (ev.key === "Escape") done(false); });
  });
}
/* ---------- back navigation ---------- */
// A pinned tooltip, a dialog and the device/group panel each add a history entry, so the browser's Back
// (or the phone's back gesture) closes the top one instead of leaving the page. Closing one in the page
// removes its entry again.
export const NAV = { layers: 0, skip: 0, popping: false, modal: false, drawer: false };
export function layerOpened() { NAV.layers++; history.pushState({ mvLayer: NAV.layers }, ""); }
export function layerClosed() { if (NAV.popping || NAV.layers <= 0) return; NAV.layers--; NAV.skip++; history.back(); }
window.addEventListener("popstate", () => {
  if (NAV.skip > 0) { NAV.skip--; return; }                // our own history.back()
  if (NAV.layers <= 0) return;
  NAV.layers--; NAV.popping = true;
  try {
    if (TIP.pinned) hideTip();
    else if (NAV.modal) closeModal();
    else if (S.selected) { S.selected = null; S.confirm = null; renderDrawer(); }
  } finally { NAV.popping = false; }
});
export function openModal(html) {
  const m = document.getElementById("modal"); m.innerHTML = `<div class="mbox">${html}</div>`; m.classList.add("open");
  if (!NAV.modal) { NAV.modal = true; layerOpened(); }
}
export function closeModal() {
  S.picker = null; PK.drag = null;
  const m = document.getElementById("modal"); m.classList.remove("open"); m.innerHTML = ""; if (!S.queue.some(q => q.status === "running")) S.queue = [];
  if (NAV.modal) { NAV.modal = false; layerClosed(); }
}
document.getElementById("modal").addEventListener("click", ev => { if (ev.target.id === "modal") closeModal(); });
export async function openSettings() {
  await refreshStatus();
  openModal(`<h2>Settings</h2>
    <p class="small muted">WebSocket address of the Matter server.</p>
    <div class="row"><input class="txt" id="wsurl2" style="flex:1" value="${esc(defaultWsUrl())}"></div>
    <div class="row" style="margin-top:14px"><button class="btn" data-act="resetvis">Reset hidden/shown endpoints</button>${backend && backend.demo ? "" : `<button class="btn" data-act="openDash">Open developer dashboard</button>`}</div>
    <h3 style="margin:20px 0 6px;font-size:14px">Actions</h3>
    <div class="roomrow"><span style="flex:1">Wait for a device to confirm an action up to</span><input class="txt num" type="number" min="1" max="300" step="1" data-act="cmdtimeout" value="${Number(prefs.cmdTimeout) || 5}"><span class="muted small">s</span></div>
    <p class="small muted" style="margin:0">Switching, identify and other commands. Can be changed per device (device panel → Settings). Sleepy devices may need longer.</p>
    <h3 style="margin:20px 0 6px;font-size:14px">Rooms</h3>
    ${prefs.rooms.length ? prefs.rooms.map(r => `<div class="roomrow"><input class="txt" value="${esc(r.name)}" data-act="roomname" data-r="${r.id}"><button class="btn small danger" data-act="roomdel" data-r="${r.id}">Delete</button></div>`).join("") : `<p class="small muted" style="margin:0">No rooms yet.</p>`}
    <button class="btn small" style="margin-top:6px" data-act="roomadd">+ Add room</button>
    <h3 style="margin:20px 0 6px;font-size:14px">History</h3>
    ${backend ? `<p class="small muted" style="margin:0 0 8px">Recorded by the companion server · ${(backend.samples ?? 0).toLocaleString()} samples${backend.oldest ? ` · oldest from ${new Date(backend.oldest).toLocaleDateString()}` : ""}. Only changes are stored. Use the chart icon next to a value to add it.</p>
      <div class="roomrow"><span style="flex:1">Keep history for</span><select class="sel" data-act="keepdays">${[30, 90, 180, 365, 730, 1825].map(d => `<option value="${d}" ${d === (S.keepPending || backend.keepDays) ? "selected" : ""}>${d < 365 ? d + " days" : d / 365 + (d === 365 ? " year" : " years")}</option>`).join("")}</select></div>
      ${S.keepPending && S.keepPending < backend.keepDays ? `<div class="roomrow" style="color:var(--bad)"><span style="flex:1" class="small">Data older than ${S.keepPending} days will be deleted right away.</span><button class="btn small danger" data-act="keepapply">Delete &amp; apply</button><button class="btn small" data-act="keepcancel">Cancel</button></div>` : ""}
      <p class="small muted" style="margin:0 0 10px">Older data is removed automatically (rolling window). Battery levels are always kept for runtime estimates.</p>
      ${Object.keys(prefs.tracked).length ? Object.entries(prefs.tracked).map(([sr, m]) => `<div class="roomrow"><span style="flex:1">${esc(m.label || sr)}</span><button class="btn small" data-act="untrack" data-s="${esc(sr)}">Stop</button></div>`).join("") : `<p class="small muted" style="margin:0">Nothing recorded yet.</p>`}`
    : `<p class="small muted" style="margin:0">History needs the companion server. Start it with <span class="mono">node matter-viewer-server.mjs</span> and open <span class="mono">http://localhost:5581</span>.</p>`}
    ${backend && !backend.demo ? `<h3 style="margin:20px 0 6px;font-size:14px">Updates</h3>
      <label style="display:flex;align-items:center;gap:8px;padding:5px 0;cursor:pointer"><input type="checkbox" data-act="updatecheck" ${prefs.updateCheck === false ? "" : "checked"}> Check GitHub for a new release once a day</label>
      <p class="small muted" style="margin:0">A new release is shown in the footer with a link to its release notes. The check sends nothing about your home.</p>` : ""}
    ${S.serverInfo ? `<details style="margin-top:16px"><summary class="small muted" style="cursor:pointer">Matter server info</summary><p class="small muted mono" style="white-space:pre-wrap">${esc(toJSON(S.serverInfo, 2))}</p></details>` : ""}
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-act="modalclose">Cancel</button><button class="btn primary" data-act="savesettings">Save & reconnect</button></div>`);
}
export function openAdd() {
  if (S.queue.length) { renderModalIfQueue(true); return; }
  openModal(`<h2>Add devices</h2>
    <p class="small muted">In the app the device is set up in, open its settings and share it with another Matter app (often called <b>Linked Matter apps & services</b>, <b>Turn on pairing mode</b> or <b>Connected services</b>), then copy the pairing code.
    Paste one code per line. Each code is valid for a few minutes, so add a few at a time.</p>
    <textarea id="codes" placeholder="1234-567-8901&#10;MT:Y.K90..."></textarea>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-act="modalclose">Cancel</button><button class="btn primary" data-act="startqueue">Add</button></div>`);
  setTimeout(() => document.getElementById("codes")?.focus(), 30);
}
export function renderModalIfQueue(force) {
  const m = document.getElementById("modal");
  if (!S.queue.length) return;
  if (!m.classList.contains("open") && !force) return;
  const running = S.queue.some(q => q.status === "running" || q.status === "waiting");
  openModal(`<h2>Adding devices</h2>
    <p class="small muted">Devices are added one after another. This usually takes 20–60 seconds each.</p>
    ${S.queue.map(q => `<div class="qrow"><span class="mono">${esc(q.code)}</span><span style="color:var(--${q.status === "done" ? "ok" : q.status === "error" ? "bad" : "muted"})">${esc(q.msg)}</span></div>`).join("")}
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn ${running ? "" : "primary"}" data-act="modalclose">${running ? "Hide (keeps running)" : "Done"}</button></div>`);
}
export async function startQueue() {
  const codes = (document.getElementById("codes").value || "").split(/\n+/).map(s => s.trim()).filter(Boolean);
  if (!codes.length) return;
  S.queue = codes.map(code => ({ code, status: "waiting", msg: "waiting" }));
  renderModalIfQueue(true);
  for (const q of S.queue) {
    q.status = "running"; q.msg = "adding…"; renderModalIfQueue();
    try {
      const node = await send("commission_with_code", { code: q.code, network_only: true }, 300000);
      q.status = "done"; q.msg = node ? `added as node ${nkey(node.node_id)}${A(node, 0, 40, 3) ? " · " + A(node, 0, 40, 3) : ""}` : "added";
      if (node) S.nodes.set(nkey(node.node_id), node);
    } catch (e) { q.status = "error"; q.msg = e.message; }
    renderModalIfQueue(); scheduleRender();
  }
}

/* ---------- toast ---------- */
export function toast(msg, err) {
  const t = document.createElement("div"); t.className = "toast" + (err ? " err" : ""); t.textContent = msg;
  document.getElementById("toasts").appendChild(t); setTimeout(() => t.remove(), err ? 6000 : 3200);
}
