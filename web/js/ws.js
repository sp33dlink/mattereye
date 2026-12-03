import { defaultWsUrl } from "./prefs.js";
import { parseJSON, toJSON } from "./json.js";
import { S, nkey } from "./state.js";
import { loadAvail } from "./offline.js";
import { render, scheduleRender } from "./render.js";
import { ingestThreadDiag, refreshThread } from "./graph.js";
import { toast } from "./layers.js";
import { histAppend } from "./chart.js";

/* ---------- websocket ---------- */
let retryTimer = null, retryDelay = 1000;
export function connect() {
  clearTimeout(retryTimer);
  const url = defaultWsUrl();
  S.status = "connecting"; S.error = ""; render();
  let ws;
  try { ws = new WebSocket(url); } catch (e) { S.status = "error"; S.error = String(e.message || e); render(); return; }
  S.ws = ws;
  ws.onopen = async () => {
    retryDelay = 1000;
    S.status = "online";
    try {
      const nodes = await send("start_listening", {});
      S.nodes.clear();
      for (const n of nodes || []) S.nodes.set(nkey(n.node_id), n);
      render();
      setTimeout(() => refreshThread(true), 1500);
    } catch (e) { toast("start_listening failed: " + e.message, true); }
  };
  ws.onmessage = ev => {
    let msg;
    try { msg = parseJSON(ev.data); } catch (e) { console.warn("bad message", e); return; }
    handleMessage(msg);
  };
  ws.onerror = () => { S.error = "Could not reach " + url; };
  ws.onclose = () => {
    for (const [, p] of S.pending) p.reject(new Error("connection closed"));
    S.pending.clear();
    if (S.ws === ws) {
      S.ws = null; S.status = "error"; if (!S.error) S.error = "Connection closed";
      render();
      retryTimer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 15000);
    }
  };
}
export function send(command, args = {}, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    if (!S.ws || S.ws.readyState !== 1) return reject(new Error("not connected"));
    const message_id = String(++S.msgId);
    let t = null;
    if (timeoutMs) t = setTimeout(() => { S.pending.delete(message_id); reject(new Error("timeout")); }, timeoutMs);
    S.pending.set(message_id, {
      resolve: v => { clearTimeout(t); resolve(v); },
      reject: e => { clearTimeout(t); reject(e); },
    });
    S.ws.send(toJSON({ message_id, command, args }));
  });
}
function handleMessage(msg) {
  if (msg.message_id !== undefined && S.pending.has(String(msg.message_id))) {
    const p = S.pending.get(String(msg.message_id)); S.pending.delete(String(msg.message_id));
    if ("error_code" in msg) p.reject(new Error(msg.details || msg.reason || ("error " + msg.error_code)));
    else p.resolve(msg.result);
    return;
  }
  if ("fabric_id" in msg || "schema_version" in msg) { S.serverInfo = msg; render(); return; }
  if (!msg.event) return;
  const d = msg.data;
  switch (msg.event) {
    case "node_added": case "node_updated": {
      const k = nkey(d.node_id), old = S.nodes.get(k);
      if (old && old.available !== d.available) {           // went offline / came back: refresh the outage data
        if (d.available === false) S.offSince.set(k, Date.now()); else S.offSince.delete(k);
        setTimeout(loadAvail, 1500);
      }
      S.nodes.set(k, d); break;
    }
    case "node_removed": S.nodes.delete(nkey(d)); if (S.selected === nkey(d)) S.selected = null; break;
    case "attribute_updated": {
      const [id, path, val] = d; const n = S.nodes.get(nkey(id));
      if (n) { n.attributes[path] = val; S.lastHeard.set(nkey(id), Date.now()); }
      histAppend(`${nkey(id)}/${path}`, val);
      break;
    }
    case "node_event": {
      if (d) S.lastHeard.set(nkey(d.node_id), Date.now());
      if (d) S.lastEvents.set(`${nkey(d.node_id)}/${d.endpoint_id}/${d.cluster_id}`, { id: d.event_id, ts: Date.now(), data: d.data });
      break;
    }
    case "server_info_updated": S.serverInfo = d; break;
    case "thread_diagnostics_updated": ingestThreadDiag(d); break;
    case "server_shutdown": toast("Matter server is shutting down", true); break;
    default: return;
  }
  scheduleRender();
}
