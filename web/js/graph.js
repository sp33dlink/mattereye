import { S, nkey } from "./state.js";
import { send } from "./ws.js";
import { F, ROLE_SHORT, nodeName, nodeNetwork, threadInfo, toHex } from "./model.js";
import { SIG_NAME, THREAD_SCALE, rssiLevel, sigColor } from "./link.js";
import { batteryClass, powerInfo } from "./battery.js";
import { esc, icon } from "./icons.js";
import { scheduleRender } from "./render.js";
import { openNode } from "./commands.js";
import { toast } from "./layers.js";

/* ---------- Thread network graph ---------- */
export const gpos = new Map();             // id -> {x,y,vx,vy,fixed}
export let graphDrag = null, view = { x: 0, y: 0, k: 1 }, lastGraphSig = "";
export function nodeByExt(hex) {
  if (!hex) return null;
  for (const n of S.nodes.values()) if (threadInfo(n).ext === hex) return n;
  return null;
}
export function ingestThreadDiag(d) {
  if (!d) return;
  S.threadDiag.set(String(d.extPanIdHex || "").toUpperCase(), d);
  // Best-effort: find any records carrying an extended address + a name.
  const walk = (o, depth) => {
    if (!o || typeof o !== "object" || depth > 6) return;
    if (Array.isArray(o)) { o.forEach(x => walk(x, depth + 1)); return; }
    let ext = null, name = null;
    for (const [k, v] of Object.entries(o)) {
      if (/ext.?addr/i.test(k) && v != null && !/pan/i.test(k)) ext = toHex(v);
      if (!name && /^(name|displayName|friendlyName|serviceName|instanceName|vendorName|modelName|deviceName)$/i.test(k) && typeof v === "string") name = v;
    }
    const vn = o.vendorName || o.vendor, mn = o.modelName || o.model;
    if (ext) S.brNames.set(ext, o.name || o.displayName || (vn && mn ? `${vn} ${mn}` : name) || "Border router");
    for (const v of Object.values(o)) if (v && typeof v === "object") walk(v, depth + 1);
  };
  walk(d, 0);
}
// Thread link level 0 (best) … 4 (worst), from RSSI or else LQI; null without data.
export function signal(rssi, lqi) {
  if (typeof rssi === "number" && rssi < 0 && rssi > -127) return rssiLevel(rssi, THREAD_SCALE);
  if (typeof lqi === "number") {
    if (lqi <= 3) return lqi >= 3 ? 0 : lqi >= 2 ? 2 : lqi >= 1 ? 4 : null;
    return lqi > 220 ? 0 : lqi > 180 ? 1 : lqi > 130 ? 2 : lqi > 80 ? 3 : 4;
  }
  return null;
}
export function buildGraph() {
  const nodes = new Map(), edges = new Map();
  const extToId = new Map();
  for (const n of S.nodes.values()) {
    if (!nodeNetwork(n).thread) continue;
    const ti = threadInfo(n), id = "n" + nkey(n.node_id);
    nodes.set(id, { id, kind: "matter", node: n, role: ti.role, ext: ti.ext, label: nodeName(n), p: powerInfo(n), off: n.available === false, hasData: Array.isArray(ti.neighbors) });
    if (ti.ext) extToId.set(ti.ext, id);
  }
  const ext = (hex, guess) => {
    if (extToId.has(hex)) return extToId.get(hex);
    const id = "x" + hex;
    if (!nodes.has(id)) nodes.set(id, { id, kind: S.brNames.has(hex) ? "br" : "ext", ext: hex, label: S.brNames.get(hex) || "Unknown " + hex.slice(-4), role: guess, hasData: false });
    else if (guess === 5 && nodes.get(id).role !== 5) nodes.get(id).role = 5;
    extToId.set(hex, id);
    return id;
  };
  const addEdge = (a, b, info) => {
    if (a === b) return;
    const key = a < b ? a + "|" + b : b + "|" + a;
    const e = edges.get(key) || { a, b, rssi: null, lqi: null, child: false };
    if (typeof info.rssi === "number" && info.rssi > -127 && (e.rssi == null || info.rssi > e.rssi)) e.rssi = info.rssi;
    if (typeof info.lqi === "number" && (e.lqi == null || info.lqi > e.lqi)) e.lqi = info.lqi;
    if (info.child) e.child = true;
    edges.set(key, e);
  };
  for (const nd of [...nodes.values()]) {
    if (nd.kind !== "matter") continue;
    const ti = threadInfo(nd.node);
    if (Array.isArray(ti.neighbors)) for (const nb of ti.neighbors) {
      const hex = toHex(F(nb, 0, "extAddress")); if (!hex) continue;
      const isChild = !!F(nb, 13, "isChild");
      const ftd = !!F(nb, 11, "fullThreadDevice"), rx = !!F(nb, 10, "rxOnWhenIdle");
      const tid = ext(hex, isChild ? (rx ? 3 : 2) : (ftd && rx ? 5 : null));
      addEdge(nd.id, tid, { rssi: F(nb, 6, "averageRssi") ?? F(nb, 7, "lastRssi"), lqi: F(nb, 5, "lqi"), child: isChild || (nd.role === 2 || nd.role === 3) });
    }
    if (Array.isArray(ti.routes)) for (const rt of ti.routes) {
      if (!F(rt, 9, "linkEstablished")) continue;
      const hex = toHex(F(rt, 0, "extAddress")); if (!hex) continue;
      const tid = ext(hex, 5);
      const li = F(rt, 5, "lqiIn"), lo = F(rt, 6, "lqiOut");
      addEdge(nd.id, tid, { lqi: li && lo ? (li + lo) / 2 : (li || lo) });
    }
  }
  return { nodes, edges: [...edges.values()] };
}
function layout(g, W, H) {
  const ids = [...g.nodes.keys()];
  let fresh = 0;
  ids.forEach((id, i) => {
    if (!gpos.has(id)) { const a = (i / Math.max(1, ids.length)) * Math.PI * 2; gpos.set(id, { x: W / 2 + Math.cos(a) * 160 + Math.random() * 10, y: H / 2 + Math.sin(a) * 160 + Math.random() * 10, vx: 0, vy: 0 }); fresh++; }
  });
  for (const id of [...gpos.keys()]) if (!g.nodes.has(id)) gpos.delete(id);
  const iters = fresh ? 400 : 60;
  const adj = new Map(ids.map(id => [id, 0]));
  for (const e of g.edges) { adj.set(e.a, adj.get(e.a) + 1); adj.set(e.b, adj.get(e.b) + 1); }
  for (let it = 0; it < iters; it++) {
    const t = 1 - it / iters;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = gpos.get(ids[i]), b = gpos.get(ids[j]);
      let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy + 0.01;
      const f = 22000 / d2; const d = Math.sqrt(d2);
      dx /= d; dy /= d; a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
    }
    for (const e of g.edges) {
      const a = gpos.get(e.a), b = gpos.get(e.b);
      const want = e.child ? 115 : 200;
      let dx = b.x - a.x, dy = b.y - a.y; const d = Math.sqrt(dx * dx + dy * dy) + 0.01;
      const f = (d - want) * 0.04; dx /= d; dy /= d;
      a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
    }
    for (const id of ids) {
      const p = gpos.get(id);
      const lonely = adj.get(id) === 0;
      p.vx += (W / 2 - p.x) * (lonely ? 0.002 : 0.01); p.vy += (H / 2 - p.y) * (lonely ? 0.002 : 0.01);
      if (p.fixed) { p.vx = p.vy = 0; continue; }
      const sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy), max = 30 * t + 1;
      if (sp > max) { p.vx = p.vx / sp * max; p.vy = p.vy / sp * max; }
      p.x += p.vx; p.y += p.vy; p.vx *= 0.5; p.vy *= 0.5;
    }
  }
  // devices without any link data: park them in a row underneath the mesh
  const lonely = ids.filter(id => adj.get(id) === 0 && !gpos.get(id).fixed);
  const linked = ids.filter(id => adj.get(id) > 0).map(id => gpos.get(id));
  if (lonely.length) {
    const maxY = linked.length ? Math.max(...linked.map(p => p.y)) : H / 2 - 120;
    const cx = linked.length ? linked.reduce((s, p) => s + p.x, 0) / linked.length : W / 2;
    lonely.forEach((id, i) => { const p = gpos.get(id); p.x = cx + (i - (lonely.length - 1) / 2) * 170; p.y = maxY + 130; });
  }
}
export let userView = false;
// "Relayout": forget all positions and the zoom
export function resetGraphLayout() { for (const p of gpos.values()) p.fixed = false; gpos.clear(); lastGraphSig = ""; userView = false; }
function fitView(W, H) {
  if (userView || !gpos.size) return;
  const ps = [...gpos.values()];
  const minX = Math.min(...ps.map(p => p.x)) - 110, maxX = Math.max(...ps.map(p => p.x)) + 110;
  const minY = Math.min(...ps.map(p => p.y)) - 60, maxY = Math.max(...ps.map(p => p.y)) + 70;
  const k = Math.max(0.3, Math.min(1.5, W / (maxX - minX), H / (maxY - minY)));
  const vbw = W / k, vbh = H / k;
  view = { k, x: -((minX + maxX) / 2 - vbw / 2), y: -((minY + maxY) / 2 - vbh / 2) };
}
export function renderThread(main) {
  const g = buildGraph();
  const W = 900, H = 640;
  const sig = [...g.nodes.keys()].sort().join(",") + "#" + g.edges.map(e => e.a + e.b).sort().join(",");
  if (sig !== lastGraphSig || !document.getElementById("gsvg")) { layout(g, W, H); lastGraphSig = sig; fitView(W, H); }
  const matter = [...g.nodes.values()].filter(x => x.kind === "matter");
  const noData = matter.filter(x => !x.hasData);
  const weak = g.edges.filter(e => signal(e.rssi, e.lqi) >= 3);
  const ext = [...g.nodes.values()].filter(x => x.kind !== "matter");

  const edgeSvg = g.edges.map(e => {
    const a = gpos.get(e.a), b = gpos.get(e.b), s = signal(e.rssi, e.lqi);
    const lbl = e.rssi != null ? `${e.rssi} dBm` : e.lqi != null ? `LQI ${e.lqi}` : "";
    return `<g><line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${sigColor(s)}" stroke-width="${e.child ? 1.6 : 2.6}" ${e.child ? 'stroke-dasharray="5 4"' : ""} opacity=".85"><title>${esc(lbl)}</title></line></g>`;
  }).join("");
  const nodeSvg = [...g.nodes.values()].map(nd => {
    const p = gpos.get(nd.id);
    const router = nd.role === 5 || nd.role === 6 || nd.role === 4;
    const r = nd.kind === "matter" ? (router ? 17 : 12) : 15;
    const stroke = nd.off ? "var(--bad)" : nd.kind === "br" ? "var(--br)" : nd.kind === "ext" ? "var(--muted)" : router ? "var(--accent)" : "var(--muted)";
    const fill = nd.kind === "br" ? "var(--br)" : nd.kind === "matter" && router ? "var(--accent)" : "var(--panel)";
    const shape = nd.kind === "matter"
      ? `<circle r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${nd.off ? 3 : 2}" ${nd.role === 2 ? 'stroke-dasharray="3 3"' : ""}/>`
      : `<rect x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" rx="5" transform="rotate(45)" fill="${fill}" stroke="${stroke}" stroke-width="2" ${nd.kind === "ext" ? 'fill-opacity=".15"' : ""}/>`;
    const sub = [];
    if (nd.off) sub.push("offline");
    if (nd.p && nd.p.battery) sub.push(nd.p.pct != null ? `🔋${nd.p.pct}%` : (nd.p.level === 2 ? "🔋critical" : nd.p.level === 1 ? "🔋low" : "🔋ok"));
    if (nd.kind === "matter" && nd.role != null) sub.push(ROLE_SHORT[nd.role] || "");
    if (nd.kind === "br") sub.push("Border router");
    if (nd.kind === "ext") sub.push(router || nd.role === 5 ? "Router · not in this fabric" : "Not in this fabric");
    const lab = nd.label.length > 22 ? nd.label.slice(0, 21) + "…" : nd.label;
    const batCls = nd.p && nd.p.battery ? batteryClass(nd.p) : "";
    return `<g class="gnode" data-gid="${esc(nd.id)}" transform="translate(${p.x},${p.y})">${shape}
      ${nd.kind === "matter" && batCls && batCls !== "ok" && batCls !== "unk" ? `<circle cx="${r * .75}" cy="${-r * .75}" r="5" fill="var(--${batCls})" stroke="var(--panel)" stroke-width="2"/>` : ""}
      <text y="${r + 14}" text-anchor="middle">${esc(lab)}</text>
      <text class="s" y="${r + 27}" text-anchor="middle" ${nd.off ? 'style="fill:var(--bad)"' : ""}>${esc(sub.filter(Boolean).join(" · "))}</text>
      <title>${esc(nd.label + (nd.ext ? "\n" + nd.ext : ""))}</title></g>`;
  }).join("");

  const graph = g.nodes.size ? `<svg class="g" id="gsvg" viewBox="${-view.x} ${-view.y} ${W / view.k} ${H / view.k}" preserveAspectRatio="xMidYMid meet">${edgeSvg}${nodeSvg}</svg>`
    : `<div class="empty"><h2>No Thread devices</h2>Add a Thread device first.</div>`;
  const rf = S.threadRefresh;
  main.innerHTML = `<div class="thread">
    <div class="graphwrap">${graph}
      <div class="gtools"><button class="btn small" data-act="threadrefresh" ${rf ? "disabled" : ""}>${icon("refresh")}${rf ? `Reading ${rf.done}/${rf.total}…` : "Refresh Thread data"}</button>
      <button class="btn small" data-act="relayout">Re-arrange</button></div>
    </div>
    <div class="side">
      <div class="box"><h3>Legend</h3><div class="legend">
        <svg width="20" height="20"><circle cx="10" cy="10" r="8" fill="var(--accent)" stroke="var(--accent)" stroke-width="2"/></svg><span>Router (mains powered, relays traffic)</span>
        <svg width="20" height="20"><circle cx="10" cy="10" r="6" fill="var(--panel)" stroke="var(--muted)" stroke-width="2"/></svg><span>End device</span>
        <svg width="20" height="20"><circle cx="10" cy="10" r="6" fill="var(--panel)" stroke="var(--muted)" stroke-width="2" stroke-dasharray="3 3"/></svg><span>Sleepy end device (battery)</span>
        <svg width="20" height="20"><rect x="4" y="4" width="12" height="12" rx="3" transform="rotate(45 10 10)" fill="var(--br)"/></svg><span>Border router</span>
        <svg width="20" height="20"><rect x="4" y="4" width="12" height="12" rx="3" transform="rotate(45 10 10)" fill="var(--muted)" fill-opacity=".15" stroke="var(--muted)" stroke-width="2"/></svg><span>Thread device not in this fabric (often your border router)</span>
        ${SIG_NAME.map((name, i) => `<svg width="20" height="8"><line x1="0" y1="4" x2="20" y2="4" stroke="${sigColor(i)}" stroke-width="3"/></svg><span>${name} (${i < 4 ? "≥ " + String(THREAD_SCALE[i]).replace("-", "−") : "&lt; " + String(THREAD_SCALE[3]).replace("-", "−")} dBm)</span>`).join("\n        ")}
        <svg width="20" height="8"><line x1="0" y1="4" x2="20" y2="4" stroke="var(--muted)" stroke-width="2" stroke-dasharray="5 4"/></svg><span>Child → parent link</span>
      </div></div>
      <div class="box"><h3>Summary</h3><div class="kv">
        <div class="k">Thread devices</div><div class="v">${matter.length}</div>
        <div class="k">Routers</div><div class="v">${matter.filter(x => [4, 5, 6].includes(x.role)).length}</div>
        <div class="k">Offline</div><div class="v" ${matter.some(x => x.off) ? 'style="color:var(--bad)"' : ""}>${matter.filter(x => x.off).length}</div>
        <div class="k">Outside fabric</div><div class="v">${ext.length}</div>
        <div class="k">Weak links</div><div class="v" ${weak.length ? 'style="color:var(--bad)"' : ""}>${weak.length}</div>
      </div></div>
      ${weak.length ? `<div class="box"><h3>Weak links</h3>${weak.map(e => `<div class="lrow" data-act="open" data-n="${esc(e.a.startsWith("n") ? e.a.slice(1) : e.b.startsWith("n") ? e.b.slice(1) : "")}"><span>${esc(g.nodes.get(e.a).label)} ↔ ${esc(g.nodes.get(e.b).label)}</span><span style="color:var(--bad)">${e.rssi != null ? e.rssi + " dBm" : "LQI " + e.lqi}</span></div>`).join("")}</div>` : ""}
      ${noData.length ? `<div class="box"><h3>No link data yet</h3><p class="small muted" style="margin-top:0">These devices haven't reported their neighbor table. Sleepy devices answer slowly — press <b>Refresh Thread data</b>. Some devices don't support Thread diagnostics at all.</p>${noData.map(x => `<div class="lrow" data-act="open" data-n="${esc(nkey(x.node.node_id))}"><span>${esc(x.label)}</span><span class="muted">${x.off ? "offline" : ROLE_SHORT[x.role] || ""}</span></div>`).join("")}</div>` : ""}
    </div></div>`;
  bindGraph();
}
function bindGraph() {
  const svg = document.getElementById("gsvg"); if (!svg) return;
  const toWorld = (ev) => { const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY; return pt.matrixTransform(svg.getScreenCTM().inverse()); };
  svg.onpointerdown = ev => {
    const g = ev.target.closest(".gnode");
    svg.setPointerCapture(ev.pointerId);
    if (g) { const id = g.dataset.gid, w = toWorld(ev), p = gpos.get(id); graphDrag = { id, ox: w.x - p.x, oy: w.y - p.y, moved: false }; }
    else graphDrag = { pan: true, sx: ev.clientX, sy: ev.clientY, vx: view.x, vy: view.y, moved: false };
  };
  svg.onpointermove = ev => {
    if (!graphDrag) return;
    if (graphDrag.pan) {
      const r = svg.getBoundingClientRect(), sc = (900 / view.k) / r.width;
      view.x = graphDrag.vx + (ev.clientX - graphDrag.sx) * sc; view.y = graphDrag.vy + (ev.clientY - graphDrag.sy) * sc;
      svg.setAttribute("viewBox", `${-view.x} ${-view.y} ${900 / view.k} ${640 / view.k}`);
      graphDrag.moved = true; userView = true; return;
    }
    const w = toWorld(ev), p = gpos.get(graphDrag.id);
    p.x = w.x - graphDrag.ox; p.y = w.y - graphDrag.oy; p.fixed = true; graphDrag.moved = true;
    const el = svg.querySelector(`[data-gid="${CSS.escape(graphDrag.id)}"]`);
    el.setAttribute("transform", `translate(${p.x},${p.y})`);
    for (const ln of svg.querySelectorAll("line")) ln.remove();
    svg.insertAdjacentHTML("afterbegin", buildGraph().edges.map(e => { const a = gpos.get(e.a), b = gpos.get(e.b), s = signal(e.rssi, e.lqi); return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${sigColor(s)}" stroke-width="${e.child ? 1.6 : 2.6}" ${e.child ? 'stroke-dasharray="5 4"' : ""} opacity=".85"/>`; }).join(""));
  };
  svg.onpointerup = ev => {
    const d = graphDrag; graphDrag = null;
    if (d && !d.moved && d.id && d.id.startsWith("n")) openNode(d.id.slice(1));
    if (d && !d.moved && d.id && d.id.startsWith("x")) toast(`External Thread device ${d.id.slice(1)} — not part of this Matter fabric (e.g. a border router or a device only paired to another Matter controller).`);
    scheduleRender();
  };
  svg.onwheel = ev => {
    ev.preventDefault();
    const w = toWorld(ev), k2 = Math.max(0.3, Math.min(4, view.k * (ev.deltaY < 0 ? 1.12 : 1 / 1.12)));
    const vbw = 900 / k2, vbh = 640 / k2, r = svg.getBoundingClientRect();
    const fx = (ev.clientX - r.left) / r.width, fy = (ev.clientY - r.top) / r.height;
    view.x = -(w.x - fx * vbw); view.y = -(w.y - fy * vbh); view.k = k2; userView = true;
    svg.setAttribute("viewBox", `${-view.x} ${-view.y} ${vbw} ${vbh}`);
  };
}
export async function refreshThread(silent) {
  if (S.threadRefresh || S.status !== "online") return;
  const targets = [...S.nodes.values()].filter(n => nodeNetwork(n).thread && n.available !== false);
  if (!targets.length) return;
  S.threadRefresh = { done: 0, total: targets.length }; scheduleRender();
  const paths = ["0/53/1", "0/53/7", "0/53/8", "0/53/0", "0/53/64"];
  const queue = [...targets];
  const worker = async () => {
    while (queue.length) {
      const n = queue.shift();
      for (const path of paths) {
        try {
          const res = await send("read_attribute", { node_id: n.node_id, attribute_path: path }, 30000);
          applyRead(n, path, res);
        } catch (e) { if (path === "0/53/7") break; }
      }
      S.threadRefresh.done++; scheduleRender();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  S.threadRefresh = null; scheduleRender();
  if (!silent) toast("Thread data refreshed");
}
export function applyRead(n, path, res) {
  if (res && typeof res === "object" && !Array.isArray(res)) {
    let hit = false;
    for (const [p, v] of Object.entries(res)) if (/^\d+\/\d+\/\d+$/.test(p)) { n.attributes[p] = v; hit = true; }
    if (hit) return;
  }
  if (res !== undefined) n.attributes[path] = res;
}
