

/* ---------- state ---------- */
export const S = {
  avail: {},                  // node -> { since, drops7, drops, first } from the companion server (api/avail)
  offSince: new Map(),        // node -> ts it went offline while this page was open (fallback without the server)
  busy: new Set(),            // "node/ep/toggle", "node/ping", "g:id/toggle" … while a command waits for its answer
  linksAll: new Set(),        // "Weak connection" cards whose full link list is shown
  ws: null, status: "idle", error: "", serverInfo: null,
  nodes: new Map(),           // key -> node
  pending: new Map(), msgId: Math.floor(Math.random() * 1e6),
  lastEvents: new Map(),      // "node/ep/cluster" -> {event_id, ts}
  threadDiag: new Map(),      // extPanId -> raw data
  brNames: new Map(),         // EXTHEX -> name (from server's border-router diagnostics)
  view: "overview", selected: null, filter: "all", search: "",
  openRaw: new Set(), openEps: new Set(), confirm: null,
  threadRefresh: null, queue: [],
  selecting: false, sel: new Set(),
  hist: new Map(), histRange: {}, logs: new Map(),
};
export const nkey = id => String(id);
