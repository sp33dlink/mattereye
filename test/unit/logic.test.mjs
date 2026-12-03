// Unit tests for the page's pure logic: node --test test/unit/
import "./dom.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { parseJSON, toJSON } from "../../web/js/json.js";
import { kelvin, kelvinRgb, hsvRgb, rgbHs, xyRgb, rgbXy, validMireds, sameColor, colorName, lightColor, ctRange } from "../../web/js/color.js";
import { runtimeClass, drainCompare, fmtRemaining, fmtRate, batteryWarnings } from "../../web/js/battery.js";
import { fmtDur } from "../../web/js/chart.js";
import { serverVersions } from "../../web/js/render.js";
import { S } from "../../web/js/state.js";

// a node with attributes "ep/cluster/attr" → value
const node = attrs => ({ node_id: 1, available: true, attributes: attrs });
const near = (a, b, d, msg) => assert.ok(Math.abs(a - b) <= d, `${msg ?? ""} ${a} ≉ ${b} (±${d})`);

test("parseJSON keeps 64-bit integers exact", () => {
  const v = parseJSON('{"id": 18446744073709551615, "small": 42, "neg": -9007199254740993, "f": 1.5e3, "s": "12345678901234567890"}');
  assert.equal(v.id, 18446744073709551615n);
  assert.equal(v.small, 42);
  assert.equal(v.neg, -9007199254740993n);
  assert.equal(v.f, 1500);
  assert.equal(v.s, "12345678901234567890");      // numbers inside strings stay strings
  assert.deepEqual(parseJSON(toJSON(v)), v);      // and survive the round trip
});

test("kelvin and mireds", () => {
  assert.equal(kelvin(370), 2700);
  assert.equal(kelvin(300), 3330);                // steps of 10 K
  assert.equal(kelvin(153), 6540);
  assert.ok(kelvinRgb(6500).every(v => v >= 240), "daylight is nearly white");
  const [r, , b] = kelvinRgb(2200); assert.ok(r === 255 && b < 120, "warm white is orange");
});

test("validMireds rejects the values some lights report", () => {
  for (const v of [153, 370, 500, 50, 1000]) assert.ok(validMireds(v), v);
  for (const v of [0, 65279, 49, 1001, null, undefined, "370"]) assert.ok(!validMireds(v), String(v));
});

test("hue/saturation ↔ RGB ↔ xy round trips", () => {
  assert.deepEqual(hsvRgb(0, 1), [255, 0, 0]);
  assert.deepEqual(hsvRgb(120, 1), [0, 255, 0]);
  assert.deepEqual(hsvRgb(0, 0), [255, 255, 255]);
  for (const [h, s] of [[0, 1], [30, 0.8], [200, 0.5], [300, 1]]) {
    const back = rgbHs(hsvRgb(h, s));
    near(back.h, h, 1.5, "hue"); near(back.s, s, 0.01, "sat");
    const [x, y] = rgbXy(hsvRgb(h, s)), again = rgbHs(xyRgb(x, y));
    near(again.h, h, 2, "hue via xy"); near(again.s, s, 0.02, "sat via xy");
  }
});

test("sameColor and colorName", () => {
  assert.ok(sameColor({ ct: 370 }, { ct: 375 }));
  assert.ok(!sameColor({ ct: 370 }, { h: 30, s: 1 }));
  assert.ok(sameColor({ h: 358, s: 1 }, { h: 2, s: 1 }));       // hue wraps around
  assert.ok(!sameColor({ h: 0, s: 1 }, { h: 20, s: 1 }));
  assert.equal(colorName({ ct: 370 }), "2700 K");
  assert.equal(colorName({ h: 220, s: 1 }), "Blue");
  assert.equal(colorName({ h: 220, s: 0.05 }), "White");
});

test("lightColor reads the value of the current color mode", () => {
  const caps = { "1/768/65532": 1 | 16 };                        // hue/sat + temperature
  assert.deepEqual(lightColor(node({ ...caps, "1/768/8": 2, "1/768/7": 370 }), 1), { ct: 370 });
  const hs = lightColor(node({ ...caps, "1/768/8": 0, "1/768/0": 127, "1/768/1": 254, "1/768/7": 370 }), 1);
  near(hs.h, 180, 1); assert.equal(hs.s, 1);
  // a light in temperature mode that reports 65279 is showing a color: use hue/sat
  const bogus = lightColor(node({ ...caps, "1/768/8": 2, "1/768/7": 65279, "1/768/0": 0, "1/768/1": 254 }), 1);
  assert.equal(bogus.ct, undefined); near(bogus.h, 0, 1);
  assert.equal(lightColor(node({ "1/6/0": true }), 1), null);  // no color cluster
});

test("ctRange ignores impossible limits", () => {
  assert.deepEqual(ctRange(node({ "1/768/16395": 0, "1/768/16396": 65279 }), 1), [153, 500]);
  assert.deepEqual(ctRange(node({ "1/768/16395": 200, "1/768/16396": 454 }), 1), [200, 454]);
});

test("battery runtime warnings", () => {
  assert.equal(runtimeClass({ status: "ok", remainingDays: 45 }), "");
  assert.equal(runtimeClass({ status: "ok", remainingDays: 20 }), "warn");
  assert.equal(runtimeClass({ status: "ok", remainingDays: 5 }), "bad");
  assert.equal(runtimeClass({ status: "learning", remainingDays: 5 }), "");
  assert.equal(fmtRemaining(1), "≈ 1 day");
  assert.equal(fmtRemaining(10), "≈ 10 days");
  assert.equal(fmtRemaining(21), "≈ 3 weeks");
  assert.equal(fmtRemaining(200), "≈ 7 months");
  assert.equal(fmtRemaining(1000), "≈ 2.7 years");
  assert.equal(fmtRate(0.5), "−3.5 % per week");
  assert.equal(fmtRate(0.01), "−0.3 % per month");
});

test("drain compared with the previous battery", () => {
  const e = (perDay, prev, source = "own") => ({ source, perDay, previous: { perDay: prev } });
  assert.equal(drainCompare(e(1.05, 1)), null);                  // under 15 %: not shown
  assert.deepEqual(drainCompare(e(1.3, 1)), { ratio: 1.3, txt: "30 % faster", warn: false });
  assert.equal(drainCompare(e(1.6, 1)).warn, true);
  assert.equal(drainCompare(e(3, 1)).txt, "3× faster");
  assert.equal(drainCompare(e(0.25, 1)).txt, "4× slower");
  assert.equal(drainCompare(e(3, 1, "previous")), null);         // still using the previous battery's rate
});

test("batteryWarnings combines runtime and drain", () => {
  S.battery = { "7/1/47/12": { status: "ok", remainingDays: 8, source: "own", perDay: 2, previous: { perDay: 1 } } };
  assert.deepEqual(batteryWarnings("7", { ep: 1 }), [{ cls: "bad", text: "≈ 8 days left" }, { cls: "warn", text: "drains 2× faster" }]);
  assert.deepEqual(batteryWarnings("8", { ep: 1 }), []);
});

test("fmtDur", () => {
  assert.equal(fmtDur(5 * 60000), "5 min");
  assert.equal(fmtDur(90 * 60000), "1 h 30 min");
  assert.equal(fmtDur(4 * 3600000), "4 h");
  assert.equal(fmtDur(72 * 3600000), "3 days");
});

test("serverVersions splits the Matter server's sdk_version", () => {
  assert.deepEqual(serverVersions("matter-server/1.6.1 (matter.js/0.18.1)"), ["matter-server 1.6.1", "matter.js 0.18.1"]);
  assert.deepEqual(serverVersions("matter.js 0.16"), ["matter.js 0.16"]);
  assert.deepEqual(serverVersions("2024.11.4"), ["Matter server 2024.11.4"]);
  assert.deepEqual(serverVersions(undefined), []);
});
