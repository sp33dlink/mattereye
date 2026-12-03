import { prefs, savePrefs } from "./prefs.js";
import { S } from "./state.js";
import { A, has, nodeName } from "./model.js";
import { esc, icon } from "./icons.js";
import { invoke } from "./commands.js";
import { closeModal, openModal, toast } from "./layers.js";
import { groupById, groupState } from "./rooms.js";

/* ---------- color ---------- */
// A color is { h: 0–360, s: 0–1 } (hue and saturation at full brightness) or { ct: mireds } (white light).
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const kelvin = m => Math.round(1e6 / m / 10) * 10;          // lights store mireds; show kelvin in steps of 10
export function kelvinRgb(k) {                                    // black-body color of white light
  const t = k / 100; let r, g, b;
  if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307; }
  else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); b = 255; }
  return [r, g, b].map(v => Math.round(clamp(v, 0, 255)));
}
export function hsvRgb(h, s) { const f = n => { const k = (n + h / 60) % 6; return 255 * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))); }; return [f(5), f(3), f(1)].map(Math.round); }
export function rgbHs([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0;
  if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return { h, s: mx ? d / mx : 0 };
}
const gammaOut = v => v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055, gammaIn = v => v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92;
export function xyRgb(x, y) {                                     // CIE 1931 xy (full brightness) → sRGB
  const X = x / y, Z = (1 - x - y) / y;
  let c = [X * 3.2406 - 1.5372 - Z * 0.4986, -X * 0.9689 + 1.8758 + Z * 0.0415, X * 0.0557 - 0.2040 + Z * 1.0570].map(v => Math.max(0, v));
  const m = Math.max(...c) || 1; return c.map(v => Math.round(255 * clamp(gammaOut(v / m), 0, 1)));
}
export function rgbXy(rgb) {
  const [r, g, b] = rgb.map(v => gammaIn(v / 255));
  const X = r * 0.4124 + g * 0.3576 + b * 0.1805, Y = r * 0.2126 + g * 0.7152 + b * 0.0722, Z = r * 0.0193 + g * 0.1192 + b * 0.9505, sum = X + Y + Z || 1;
  return [X / sum, Y / sum];
}
export const rgbCss = c => `rgb(${c.join(",")})`;
const colorRgb = c => c.ct != null ? kelvinRgb(1e6 / c.ct) : hsvRgb(c.h, c.s);
export const colorCss = c => c ? rgbCss(colorRgb(c)) : "var(--line)";
export function colorName(c) {
  if (!c) return "";
  if (c.ct != null) return kelvin(c.ct) + " K";
  if (c.s < 0.12) return "White";
  return [[15, "Red"], [40, "Orange"], [68, "Yellow"], [155, "Green"], [195, "Cyan"], [255, "Blue"], [290, "Purple"], [335, "Pink"], [361, "Red"]].find(([d]) => c.h < d)[1];
}
export const sameColor = (a, b) => !!a && !!b && (a.ct != null ? b.ct != null && Math.abs(a.ct - b.ct) < 8
  : b.ct == null && Math.abs(((a.h - b.h + 540) % 360) - 180) < 6 && Math.abs(a.s - b.s) < 0.05);
export function colorCaps(n, ep) {
  const fm = Number(A(n, ep, 768, 65532) || 0) | Number(A(n, ep, 768, 16394) || 0);
  return { hs: !!(fm & 1), xy: !!(fm & 8), ct: !!(fm & 16) || A(n, ep, 768, 7) != null };
}
// Some lights report impossible values (a range of 0–65279 mireds, or 65279 as the temperature while showing
// a color), so only 50–1000 mireds (20000–1000 K) count; otherwise 153–500 (6500–2000 K).
export const validMireds = v => typeof v === "number" && v >= 50 && v <= 1000;
export const ctRange = (n, ep) => { const mn = A(n, ep, 768, 16395), mx = A(n, ep, 768, 16396); return [validMireds(mn) ? mn : 153, validMireds(mx) && mx > (validMireds(mn) ? mn : 153) ? mx : 500]; };
// The light's current color, read according to its color mode (0 hue/sat, 1 xy, 2 temperature, 3 enhanced hue).
// The values of the other modes are stale (a light in color mode may report any temperature).
export function lightColor(n, ep) {
  if (!has(n, ep, 768)) return null;
  const mode = A(n, ep, 768, 8) ?? A(n, ep, 768, 16385), ct = A(n, ep, 768, 7), caps = colorCaps(n, ep);
  const white = validMireds(ct) ? { ct } : null;
  if (!caps.hs && !caps.xy) return white;
  if (mode === 2 && white) return white;                    // (a light claiming white mode without a valid temperature shows a color)
  if (mode === 1) { const x = A(n, ep, 768, 3), y = A(n, ep, 768, 4); if (typeof x === "number" && typeof y === "number" && y > 0) return rgbHs(xyRgb(x / 65535, y / 65535)); }
  const eh = A(n, ep, 768, 16384), h = A(n, ep, 768, 0), s = A(n, ep, 768, 1);
  if (mode === 3 && typeof eh === "number") return { h: eh / 65535 * 360, s: (s ?? 254) / 254 };
  if (typeof h === "number") return { h: h / 254 * 360, s: (s ?? 254) / 254 };
  return white;
}
// Sends a color to a light, switching it on first if needed. White goes as a temperature (if the light can),
// colors as hue/saturation, or as xy for lights without hue/saturation.
export async function applyColor(k, ep, c) {
  const n = S.nodes.get(k); if (!n || !has(n, ep, 768) || n.available === false) return false;
  const caps = colorCaps(n, ep), opt = { transitionTime: 0, optionsMask: 0, optionsOverride: 0 };
  if (A(n, ep, 6, 0) === false && !(await invoke(k, ep, 6, "On"))) return false;
  if (c.ct != null && caps.ct) { const [mn, mx] = ctRange(n, ep); return invoke(k, ep, 768, "MoveToColorTemperature", { colorTemperatureMireds: Math.round(clamp(c.ct, mn, mx)), ...opt }); }
  const hs = c.ct != null ? rgbHs(kelvinRgb(1e6 / c.ct)) : c;
  if (caps.hs) return invoke(k, ep, 768, "MoveToHueAndSaturation", { hue: Math.min(254, Math.round(hs.h / 360 * 254)), saturation: Math.round(hs.s * 254), ...opt });
  if (caps.xy) { const [x, y] = rgbXy(hsvRgb(hs.h, hs.s)); return invoke(k, ep, 768, "MoveToColor", { colorX: Math.round(x * 65535), colorY: Math.round(y * 65535), ...opt }); }
  return false;
}
// One color: a plain circle; several: a pie with one slice per color.
export function swatchBg(colors) {
  const cs = colors.filter(Boolean).map(colorCss); if (!cs.length) return "var(--line)";
  if (new Set(cs).size === 1) return cs[0];
  const step = 360 / cs.length; return `conic-gradient(${cs.map((c, i) => `${c} ${i * step}deg ${(i + 1) * step}deg`).join(",")})`;
}
// Color temperature slider in kelvin, warm on the left; the track shows the colors, the knob the current one.
// "idle": the light shows a color right now, so the slider has no value (moving it switches to white).
function ctGradient(minK, maxK) { return `linear-gradient(90deg,${[0, .25, .5, .75, 1].map(f => `${rgbCss(kelvinRgb(minK + (maxK - minK) * f))} ${f * 100}%`).join(",")})`; }
export function ctSliderHtml(attrs, mn, mx, m) {
  const minK = Math.ceil(1e6 / mx / 10) * 10, maxK = Math.floor(1e6 / mn / 10) * 10, active = typeof m === "number" && m > 0;
  const K = active ? clamp(kelvin(m), minK, maxK) : Math.round((minK + maxK) / 20) * 10;
  return `<input class="grow ctk ${active ? "" : "idle"}" type="range" min="${minK}" max="${maxK}" step="10" value="${K}" ${attrs} style="--ctgrad:${ctGradient(minK, maxK)};--thumb:${rgbCss(kelvinRgb(K))}"><span class="val">${active ? K + " K" : "—"}</span>`;
}
export const groupColorLights = st => st.lights.filter(m => has(m.n, m.ep, 768) && (colorCaps(m.n, m.ep).hs || colorCaps(m.n, m.ep).xy));

/* color picker (modal): wheel, whites, presets; for a group the lights to color can be picked */
export const PK = { drag: null, last: "" };
export function openColorPicker(target) { S.picker = { ...target, sel: null, edit: false, live: null }; PK.last = ""; renderPicker(); }
function pickerTargets() {
  const p = S.picker; if (!p) return [];
  if (p.g) { const g = groupById(p.g); return g ? groupColorLights(groupState(g)).map(m => ({ k: m.k, ep: m.ep, key: m.key, n: m.n })) : []; }
  const n = S.nodes.get(p.k); return n ? [{ k: p.k, ep: Number(p.ep), key: `${p.k}/${p.ep}`, n }] : [];
}
const pickerSel = () => pickerTargets().filter(t => !S.picker.sel || S.picker.sel.has(t.key));
function pkDotStyle(c) {
  if (!c || c.ct != null) return "display:none";
  const a = c.h * Math.PI / 180; return `left:${50 + Math.cos(a) * c.s * 50}%;top:${50 + Math.sin(a) * c.s * 50}%;background:${colorCss(c)}`;
}
export function renderPicker() {
  const p = S.picker; if (!p) return;
  const all = pickerTargets(); if (!all.length) { closeModal(); return; }
  const g = p.g ? groupById(p.g) : null, sel = pickerSel();
  const cur = p.live || (sel.length ? lightColor(sel[0].n, sel[0].ep) : null);
  const curBg = p.live ? colorCss(p.live) : swatchBg(sel.map(t => lightColor(t.n, t.ep)));
  const anyCt = sel.some(t => colorCaps(t.n, t.ep).ct);
  const presets = (prefs.colorPresets || []).filter(pr => pr.all || (g && pr.group === g.id));
  const html = `<div class="picker">
    <div class="pk-head"><span class="pk-cur" style="background:${curBg}"></span><h2>${esc(g ? g.name : nodeName(all[0].n))}</h2></div>
    ${g ? `<div class="pk-members">${all.map(t => `<button class="chip small ${!p.sel || p.sel.has(t.key) ? "act" : ""}" data-act="pkmem" data-key="${esc(t.key)}"><span class="swatch" style="background:${colorCss(lightColor(t.n, t.ep))}"></span>${esc(nodeName(t.n))}</button>`).join("")}</div>
      <p class="small muted" style="margin:6px 0 0">Choose which lights to color. A color or white goes to the selected lights.</p>` : ""}
    <div class="pk-wheel" data-wheel><div class="pk-dot" style="${pkDotStyle(cur)}"></div></div>
    ${anyCt ? `<div class="pk-whites">${[2200, 2700, 3000, 4000, 5000, 6500].map(K => `<button class="pk-sw" data-act="pkwhite" data-k="${K}" title="White ${K} K" style="background:${rgbCss(kelvinRgb(K))}"></button>`).join("")}</div>` : ""}
    <h3 class="pk-h3">Presets${presets.length ? `<button class="btn small" data-act="pkedit">${p.edit ? "Done" : "Edit"}</button>` : ""}</h3>
    <div class="pk-presets">${presets.map(pr => `<span class="pk-pre"><button class="pk-sw" data-act="pkpreset" data-id="${esc(pr.id)}" title="${esc(pr.all ? colorName(pr.all) : Object.values(pr.map).map(colorName).join(" · "))}" style="background:${pr.all ? colorCss(pr.all) : swatchBg(Object.values(pr.map))}"></button>${p.edit ? `<button class="pk-del" data-act="pkdel" data-id="${esc(pr.id)}" aria-label="Delete preset">${icon("x")}</button>` : ""}</span>`).join("")}<button class="pk-sw pk-add" data-act="pksave" title="Save as a preset">${icon("plus")}</button></div>
    <p class="small muted" style="text-align:center">${g ? "+ saves the current color of every light in the group: one color for all, or a different one per light." : "+ saves the light's current color."}</p>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn primary" data-act="modalclose">Done</button></div>
  </div>`;
  if (html === PK.last && document.querySelector("#modal .picker")) return;
  PK.last = html;
  const box = document.querySelector("#modal.open .mbox");
  if (box && box.querySelector(".picker")) box.innerHTML = html; else openModal(html);
}
function wheelColor(el, ev) {
  const r = el.getBoundingClientRect(), x = ev.clientX - r.left - r.width / 2, y = ev.clientY - r.top - r.height / 2;
  let h = Math.atan2(y, x) * 180 / Math.PI; if (h < 0) h += 360;
  return { h, s: Math.min(1, Math.hypot(x, y) / (r.width / 2)) };
}
function pkLive(c) {
  S.picker.live = c;
  const dot = document.querySelector("#modal .pk-dot"), cur = document.querySelector("#modal .pk-cur");
  if (dot) dot.setAttribute("style", pkDotStyle(c)); if (cur) cur.style.background = colorCss(c);
}
async function pkApply(c, map) {                     // map: preset with a color per light
  const p = S.picker; if (!p) return;
  p.live = map ? null : c; renderPicker();
  const targets = map ? pickerTargets().filter(t => map[t.key]) : pickerSel();
  await Promise.all(targets.map(t => applyColor(t.k, t.ep, map ? map[t.key] : c)));
  setTimeout(() => { if (S.picker === p && !PK.drag) { p.live = null; renderPicker(); } }, 2500);
}
document.addEventListener("pointerdown", ev => {
  const el = ev.target.closest && ev.target.closest("[data-wheel]"); if (!el || !S.picker) return;
  ev.preventDefault(); el.setPointerCapture(ev.pointerId); PK.drag = el; pkLive(wheelColor(el, ev));
});
document.addEventListener("pointermove", ev => { if (PK.drag) pkLive(wheelColor(PK.drag, ev)); });
document.addEventListener("pointerup", ev => { if (!PK.drag) return; const c = wheelColor(PK.drag, ev); PK.drag = null; pkApply(c); });
export function pkAction(a, t) {
  const p = S.picker; if (!p) return;
  if (a === "pkmem") {
    const keys = pickerTargets().map(x => x.key), sel = new Set(p.sel || keys);
    if (sel.has(t.dataset.key)) { if (sel.size > 1) sel.delete(t.dataset.key); } else sel.add(t.dataset.key);
    p.sel = sel.size === keys.length ? null : sel; renderPicker();
  }
  if (a === "pkwhite") pkApply({ ct: Math.round(1e6 / Number(t.dataset.k)) });
  if (a === "pkpreset") { const pr = (prefs.colorPresets || []).find(x => x.id === t.dataset.id); if (pr) pkApply(pr.all, pr.all ? null : pr.map); }
  if (a === "pkedit") { p.edit = !p.edit; renderPicker(); }
  if (a === "pkdel") { prefs.colorPresets = (prefs.colorPresets || []).filter(x => x.id !== t.dataset.id); if (!prefs.colorPresets.some(pr => pr.all || pr.group === p.g)) p.edit = false; savePrefs(); renderPicker(); }
  if (a === "pksave") {
    const cols = pickerTargets().map(x => [x.key, lightColor(x.n, x.ep)]).filter(([, c]) => c);
    if (!cols.length) { toast("No color to save yet", true); return; }
    const id = Math.random().toString(36).slice(2, 9);
    const one = cols.every(([, c]) => sameColor(c, cols[0][1]));
    const pr = one ? { id, all: cols[0][1] } : { id, group: p.g, map: Object.fromEntries(cols) };
    prefs.colorPresets = [...(prefs.colorPresets || []), pr]; savePrefs(); renderPicker();
    toast(one ? "Preset saved" : `Preset saved with ${cols.length} colors`);
  }
}
