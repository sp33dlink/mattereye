// Minimal headless Chrome driver over the DevTools protocol (no npm packages).
// Used by test/smoke.mjs (CI) and test/screenshots.mjs (README images).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CANDIDATES = [
  process.env.CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
].filter(Boolean);
export const findChrome = () => CANDIDATES.find(p => fs.existsSync(p)) || null;

// Starts Chrome with a fresh profile and waits for its DevTools address.
// On failure the process and the profile are cleaned up.
async function startChrome(exe, timeoutMs) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "mv-chrome-"));
  const proc = spawn(exe, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--hide-scrollbars", "--no-sandbox", "about:blank"],
    { stdio: ["ignore", "ignore", "pipe"] });
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let err = "";
      const t = setTimeout(() => reject(new Error(`Chrome did not start within ${timeoutMs / 1000} s:\n${err}`)), timeoutMs);
      proc.stderr.on("data", d => { err += d; const m = err.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(t); resolve(m[1]); } });
      proc.on("exit", c => { clearTimeout(t); reject(new Error(`Chrome exited (${c}):\n${err}`)); });
    });
    return { proc, profile, wsUrl };
  } catch (e) {
    await new Promise(r => { if (proc.exitCode !== null) return r(); proc.once("exit", r); proc.kill("SIGKILL"); setTimeout(r, 5000); });
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
    throw e;
  }
}

// Chrome sometimes starts slowly on shared CI machines: wait 30 s, and try once more before giving up.
const START_ATTEMPTS = 2, START_TIMEOUT_MS = 30000;

export async function launch() {
  const exe = findChrome();
  if (!exe) throw new Error("Chrome not found (set CHROME=/path/to/chrome)");
  let started;
  for (let attempt = 1; !started; attempt++) {
    try { started = await startChrome(exe, START_TIMEOUT_MS); }
    catch (e) {
      if (attempt >= START_ATTEMPTS) throw e;
      console.log(`- ${e.message.split("\n")[0].replace(/:$/, "")}; trying again`);
    }
  }
  const { proc, profile, wsUrl } = started;
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const listeners = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
    else if (m.method) listeners.forEach(l => l(m));
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params, sessionId }));
  });
  return {
    async newPage() {
      const { targetId } = await send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      const s = (method, params) => send(method, params, sessionId);
      const errors = [];
      listeners.push(m => {
        if (m.sessionId !== sessionId) return;
        if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
        if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map(a => a.value ?? a.description).join(" "));
      });
      await s("Page.enable"); await s("Runtime.enable");
      const page = {
        errors, send: s,
        async goto(url) { await s("Page.navigate", { url }); },
        async eval(expr) {
          const r = await s("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
          if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
          return r.result.value;
        },
        async waitFor(expr, ms = 15000) {
          const end = Date.now() + ms;
          for (;;) { try { if (await page.eval(expr)) return; } catch {} if (Date.now() > end) throw new Error("timed out waiting for: " + expr); await new Promise(r => setTimeout(r, 150)); }
        },
        async viewport(width, height, { mobile = false, scale = 2, dark = false } = {}) {
          await s("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile });
          await s("Emulation.setTouchEmulationEnabled", { enabled: mobile });
          await s("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
        },
        async screenshot(file, clip) {
          const { data } = await s("Page.captureScreenshot", { format: "png", ...(clip ? { clip: { ...clip, scale: 1 }, captureBeyondViewport: false } : {}) });
          fs.writeFileSync(file, Buffer.from(data, "base64"));
        },
      };
      return page;
    },
    async close() {
      try { ws.close(); } catch {}
      await new Promise(r => { proc.once("exit", r); proc.kill(); setTimeout(r, 5000); });
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
    },
  };
}
