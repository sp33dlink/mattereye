import { prefs } from "./prefs.js";
import { S, nkey } from "./state.js";
import { A, CL, DT, F, UTILITY_DT, clustersOf, deviceTypes, has } from "./model.js";
import { HIST } from "./chart.js";
import { colorCaps, colorCss, colorName, ctRange, kelvin, lightColor } from "./color.js";

/* ---------- endpoint interpretation ---------- */
const INTERESTING_CL = new Set([6,8,768,257,258,513,514,69,1024,1026,1027,1028,1029,1030,1036,1037,1043,1045,1066,1067,1068,1069,1070,1071,91,92,144,145,59,80,129]);
const CAT_BY_DT = {
  256:"light",257:"light",268:"light",269:"light",272:"plug",273:"light",266:"plug",267:"plug",
  259:"switch",260:"switch",261:"switch",15:"switch",21:"contact",67:"leak",65:"leak",68:"leak",263:"motion",262:"lux",
  770:"temp",775:"humid",773:"temp",774:"temp",44:"air",118:"smoke",10:"lock",514:"cover",769:"thermo",768:"thermo",777:"thermo",
  43:"fan",45:"fan",66:"valve",1296:"energy",1292:"energy",14:"bridge",2128:"contact",
};
export function categoryFor(n, ep) {
  for (const t of deviceTypes(n, ep)) if (CAT_BY_DT[t]) return CAT_BY_DT[t];
  if (has(n, ep, 6)) return "plug";
  if (has(n, ep, 1026)) return "temp";
  if (has(n, ep, 1029)) return "humid";
  if (has(n, ep, 69)) return "contact";
  return "chip";
}
export function endpointInteresting(n, ep) {
  if (ep === 0) return false;
  const dts = deviceTypes(n, ep);
  const cls = clustersOf(n, ep);
  const anyCl = cls.some(c => INTERESTING_CL.has(c));
  if (dts.length && dts.every(t => UTILITY_DT.has(t)) && !anyCl) return false;
  return anyCl;
}
export function epVisible(n, ep) {
  const v = prefs.vis[`${nkey(n.node_id)}/${ep}`];
  if (v === "hide") return false;
  if (v === "show") return true;
  return endpointInteresting(n, ep);
}
export function epTitle(n, ep) {
  const k = `${nkey(n.node_id)}/${ep}`;
  if (prefs.aliases[k]) return prefs.aliases[k];
  const bl = A(n, ep, 57, 5) || A(n, ep, 57, 3);
  const dts = deviceTypes(n, ep).filter(t => !UTILITY_DT.has(t) || deviceTypes(n, ep).length === 1);
  const tn = dts.map(t => DT[t] || ("Device type 0x" + t.toString(16))).join(" + ");
  if (bl) return `${bl}`;
  return tn || (ep === 0 ? "Root node" : "Endpoint " + ep);
}
export const r1 = v => Math.round(v * 10) / 10;
export function coverClosed(n, ep) {
  const p = A(n, ep, 258, 14);
  if (typeof p === "number") return Math.round(p / 100);
  const q = A(n, ep, 258, 8);
  return typeof q === "number" ? q : null;
}
export const coverText = c => c == null ? "—" : c <= 1 ? "Open" : c >= 99 ? "Closed" : `${100 - c}% open`;
const AQ = ["Unknown","Good","Fair","Moderate","Poor","Very poor","Extremely poor"];
const UNIT = ["ppm","ppb","ppt","mg/m³","µg/m³","ng/m³","p/m³","Bq/m³"];
const LEVEL = ["Unknown","Low","Medium","High","Critical"];
const SMOKE = ["Normal","Smoke alarm","CO alarm","Battery alert","Testing","Hardware fault","End of service","Interconnect smoke","Interconnect CO"];
export const SYSMODE = {0:"Off",1:"Auto",3:"Cool",4:"Heat",5:"Emergency heat",6:"Precooling",7:"Fan only",8:"Dry",9:"Sleep"};
export const FANMODE = {0:"Off",1:"Low",2:"Medium",3:"High",4:"On",5:"Auto",6:"Smart"};
const SWEV = {0:"Latched",1:"Pressed",2:"Long press",3:"Short release",4:"Long release",5:"Multi-press…",6:"Multi-press done"};
const LOCK = {0:"Not fully locked",1:"Locked",2:"Unlocked",3:"Unlatched"};
const DOOR = {0:"Open",1:"Closed",2:"Jammed",3:"Forced open",4:"Unspecified error",5:"Ajar"};

/* Returns readings (for overview) and an ordered list of control descriptors */
export function describe(n, ep) {
  const out = { readings: [], ctrls: [], on: null, primary: null };
  const dts = deviceTypes(n, ep);
  const isSensorType = dts.some(t => [21,67,65,68,263,262,770,775,773,774,44,118,2128].includes(t));
  const rd = (label, value, unit, cls, src) => out.readings.push({ label, value, unit: unit || "", cls: cls || "",
    series: src && HIST[src] ? `${nkey(n.node_id)}/${ep}/${src}` : null });

  // Blinds and sensors sometimes expose an On/Off cluster that does nothing useful — leave it to the raw attributes.
  const isCover = has(n, ep, 258);
  if (has(n, ep, 6) && !isCover && !(isSensorType && !dts.includes(2128))) {
    const on = A(n, ep, 6, 0);
    out.on = on === true;
    if (!isSensorType) out.ctrls.push({ k: "onoff", on: on === true });
    rd("State", on === true ? "On" : on === false ? "Off" : "—", "", on ? "ok" : "");
  }
  if (has(n, ep, 8) && !isSensorType && !isCover) {
    const lv = A(n, ep, 8, 0), mn = A(n, ep, 8, 2) ?? 1, mx = A(n, ep, 8, 3) ?? 254;
    if (typeof lv === "number") {
      const pct = Math.round(lv / 254 * 100);
      out.ctrls.push({ k: "level", lv, mn, mx, pct });
      if (out.on !== false) rd("Level", pct, "%");
    }
  }
  if (has(n, ep, 768)) {
    const fm = Number(A(n, ep, 768, 65532) || 0), capBits = Number(A(n, ep, 768, 16394) || 0);
    const ctSup = !!(fm & 16) || !!(capBits & 16) || A(n, ep, 768, 7) != null;
    const hsSup = !!(fm & 1) || !!(capBits & 1);
    const caps = colorCaps(n, ep), lc = lightColor(n, ep), colorSup = hsSup || caps.xy;
    if (ctSup) {
      const [mn, mx] = ctRange(n, ep);
      out.ctrls.push({ k: "ct", m: lc && lc.ct, mn, mx });
      if (!colorSup && lc && lc.ct != null) rd("Color temp", kelvin(lc.ct), "K");
    }
    if (colorSup) {
      out.ctrls.push({ k: "color", c: lc });
      if (lc && out.on !== false) { rd("Color", colorName(lc), ""); out.readings[out.readings.length - 1].swatch = colorCss(lc); }
    }
  }
  if (has(n, ep, 69)) {
    const v = A(n, ep, 69, 0);
    let label = "State", txt = v ? "True" : "False", cls = "";
    if (dts.includes(21) || (!dts.some(t => [67,65,68].includes(t)))) { label = "Contact"; txt = v ? "Closed" : "Open"; cls = v ? "ok" : "warn"; }
    if (dts.includes(67)) { label = "Leak"; txt = v ? "Leak detected" : "Dry"; cls = v ? "bad" : "ok"; }
    if (dts.includes(65)) { label = "Freeze"; txt = v ? "Freezing" : "OK"; cls = v ? "bad" : "ok"; }
    if (dts.includes(68)) { label = "Rain"; txt = v ? "Raining" : "Dry"; cls = v ? "warn" : "ok"; }
    if (v === null || v === undefined) txt = "—";
    rd(label, txt, "", cls);
  }
  if (has(n, ep, 1030)) { const v = A(n, ep, 1030, 0); rd("Occupancy", typeof v === "number" ? (v & 1 ? "Occupied" : "Clear") : "—", "", typeof v === "number" && (v & 1) ? "warn" : ""); }
  if (has(n, ep, 1026)) { const v = A(n, ep, 1026, 0); rd("Temperature", typeof v === "number" ? r1(v / 100) : "—", "°C", "", "1026/0"); }
  if (has(n, ep, 1029)) { const v = A(n, ep, 1029, 0); rd("Humidity", typeof v === "number" ? Math.round(v / 100) : "—", "%", "", "1029/0"); }
  if (has(n, ep, 1024)) { const v = A(n, ep, 1024, 0); rd("Illuminance", typeof v === "number" ? (v === 0 ? 0 : Math.round(Math.pow(10, (v - 1) / 10000))) : "—", "lx", "", "1024/0"); }
  if (has(n, ep, 1027)) { const v = A(n, ep, 1027, 0); rd("Pressure", typeof v === "number" ? r1(v) : "—", "hPa", "", "1027/0"); }
  if (has(n, ep, 1028)) { const v = A(n, ep, 1028, 0); rd("Flow", typeof v === "number" ? r1(v / 10) : "—", "m³/h", "", "1028/0"); }
  for (const c of [1037,1066,1069,1068,1070,1036,1043,1045,1067,1071]) {
    if (!has(n, ep, c)) continue;
    const v = A(n, ep, c, 0), u = A(n, ep, c, 8), l = A(n, ep, c, 10);
    if (typeof v === "number") rd(CL[c], v >= 100 ? Math.round(v) : r1(v), UNIT[u] || "", "", `${c}/0`);
    else if (typeof l === "number") rd(CL[c], LEVEL[l] || "—", "", l >= 3 ? "bad" : l === 2 ? "warn" : "");
  }
  if (has(n, ep, 91)) { const v = A(n, ep, 91, 0); rd("Air quality", AQ[v] || "—", "", v >= 4 ? "bad" : v === 3 ? "warn" : v ? "ok" : ""); }
  if (has(n, ep, 92)) {
    const v = A(n, ep, 92, 0);
    rd("Alarm", SMOKE[v] || "—", "", v === 0 ? "ok" : "bad");
    out.ctrls.push({ k: "selftest" });
  }
  if (has(n, ep, 144)) {
    const p = A(n, ep, 144, 8), vv = A(n, ep, 144, 4), c = A(n, ep, 144, 5);
    if (typeof p === "number" || typeof p === "bigint") rd("Power", r1(Number(p) / 1000), "W", "", "144/8");
    if (typeof vv === "number" || typeof vv === "bigint") rd("Voltage", r1(Number(vv) / 1000), "V", "", "144/4");
    if (typeof c === "number" || typeof c === "bigint") rd("Current", Math.round(Number(c)) >= 1000 ? r1(Number(c) / 1000) : Math.round(Number(c)), Math.round(Number(c)) >= 1000 ? "A" : "mA", "", "144/5");
  }
  if (has(n, ep, 145)) {
    const e = A(n, ep, 145, 1); const mwh = F(e, 0, "energy");
    if (mwh != null) rd("Energy", r1(Number(mwh) / 1e6), "kWh", "", "145/1");
  }
  if (has(n, ep, 257)) {
    const ls = A(n, ep, 257, 0), ds = A(n, ep, 257, 3);
    rd("Lock", LOCK[ls] || "—", "", ls === 1 ? "ok" : ls === 2 ? "warn" : "");
    if (typeof ds === "number") rd("Door", DOOR[ds] || "—");
    out.ctrls.push({ k: "lock", ls });
  }
  if (has(n, ep, 258)) {
    let pos = A(n, ep, 258, 14);
    pos = typeof pos === "number" ? Math.round(pos / 100) : (typeof A(n, ep, 258, 8) === "number" ? A(n, ep, 258, 8) : null);
    rd("Position", pos == null ? "—" : (pos === 0 ? "Open" : pos === 100 ? "Closed" : `${100 - pos}% open`));
    out.ctrls.push({ k: "cover", pos });
  }
  if (has(n, ep, 513)) {
    const lt = A(n, ep, 513, 0), hs = A(n, ep, 513, 18), cs = A(n, ep, 513, 17), sm = A(n, ep, 513, 28), fm = Number(A(n, ep, 513, 65532) || 0);
    if (typeof lt === "number") rd("Room", r1(lt / 100), "°C", "", "513/0");
    if (typeof hs === "number" && (fm & 1 || !(fm & 2))) rd("Heat to", r1(hs / 100), "°C");
    if (typeof cs === "number" && (fm & 2)) rd("Cool to", r1(cs / 100), "°C");
    if (typeof sm === "number") rd("Mode", SYSMODE[sm] || sm);
    out.ctrls.push({ k: "thermo", hs, cs, sm, heat: !!(fm & 1) || !(fm & 2), cool: !!(fm & 2) });
  }
  if (has(n, ep, 514)) {
    const m = A(n, ep, 514, 0), pc = A(n, ep, 514, 3);
    rd("Fan", FANMODE[m] || "—"); if (typeof pc === "number") rd("Speed", pc, "%");
    out.ctrls.push({ k: "fan", m, ps: A(n, ep, 514, 2) });
  }
  if (has(n, ep, 80)) {
    const modes = A(n, ep, 80, 2), cur = A(n, ep, 80, 3);
    if (Array.isArray(modes)) {
      const list = modes.map(m => ({ label: F(m, 0, "label"), mode: F(m, 1, "mode") }));
      const c = list.find(m => m.mode === cur);
      rd("Mode", c ? c.label : cur ?? "—");
      out.ctrls.push({ k: "mode", list, cur });
    }
  }
  if (has(n, ep, 59)) {
    const ev = S.lastEvents.get(`${nkey(n.node_id)}/${ep}/59`);
    rd("Last action", ev ? `${SWEV[ev.id] || "Event " + ev.id} · ${ago(ev.ts)}` : "—");
  }
  out.primary = out.readings[0] || null;
  return out;
}
export function ago(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return s + " s ago"; if (s < 3600) return Math.round(s / 60) + " min ago"; return Math.round(s / 3600) + " h ago";
}
