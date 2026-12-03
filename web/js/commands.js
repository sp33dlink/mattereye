import { prefs } from "./prefs.js";
import { S } from "./state.js";
import { send } from "./ws.js";
import { nodeName } from "./model.js";
import { render } from "./render.js";
import { renderDrawer } from "./drawer.js";
import { toast } from "./layers.js";

/* ---------- commands ---------- */
export const nodeOf = k => S.nodes.get(String(k));
export const PING_TIMEOUT_S = 30;                                  // ping is a diagnostic, not an action: own, longer timeout
// How long an action waits for the device's answer: per device, else global, default 5 s.
const cmdTimeoutS = k => Number(prefs.nodeTimeout?.[k]) || Number(prefs.cmdTimeout) || 5;
const cmdError = (k, e) => e.message === "timeout" ? `no answer within ${cmdTimeoutS(k)} s` : e.message;
// Returns true when the device confirmed the command.
export async function invoke(k, ep, cl, name, payload = {}, extra = {}) {
  const n = nodeOf(k); if (!n) return false;
  try {
    await send("device_command", { node_id: n.node_id, endpoint_id: Number(ep), cluster_id: Number(cl), command_name: name, payload, response_type: null, ...extra }, cmdTimeoutS(k) * 1000);
    return true;
  } catch (e) { toast(`${nodeName(n)}: ${name} failed (${cmdError(k, e)})`, true); return false; }
}
export async function writeAttr(k, path, value) {
  const n = nodeOf(k); if (!n) return false;
  try { await send("write_attribute", { node_id: n.node_id, attribute_path: path, value }, cmdTimeoutS(k) * 1000); return true; }
  catch (e) { toast(`${nodeName(n)}: write failed (${cmdError(k, e)})`, true); return false; }
}
// Runs fn while key is marked busy (switch shows a spinner knob, buttons a spinner); ignores repeat clicks.
export async function busy(key, fn) {
  if (S.busy.has(key)) return;
  S.busy.add(key); render(); renderDrawer();
  try { return await fn(); } finally { S.busy.delete(key); render(); renderDrawer(); }
}
export const spin = key => S.busy.has(key) ? `<span class="spin"></span>` : "";
export function openNode(k) { S.selected = String(k); S.confirm = null; renderDrawer(); }
