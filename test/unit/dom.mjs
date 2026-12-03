// Just enough of a browser for the page's modules to load in Node: every DOM object is a do-nothing stand-in
// (any property is another stand-in, calling one returns a stand-in). Import this before any web/js module.
const stub = new Proxy(function () {}, {
  get: (t, k) => k === Symbol.toPrimitive ? () => "" : k === Symbol.iterator ? [][Symbol.iterator] : k === "then" ? undefined : stub,
  apply: () => stub,
  construct: () => stub,
  set: () => true,
});
const storage = new Map();
globalThis.window = globalThis;
globalThis.document = stub;
globalThis.history = stub;
globalThis.location = new URL("http://localhost:5581/");
globalThis.localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.addEventListener = () => {};
globalThis.getComputedStyle = () => stub;
