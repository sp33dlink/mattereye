// Starts the helper in demo mode (simulated Matter server) on a test port with a throwaway database.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// THREADWATCH_DIR=dist tests the release build (npm run build) instead of the source
const APP = path.resolve(ROOT, process.env.THREADWATCH_DIR || ".");

// Page expression: devices on the dashboard (device cards plus the members of group cards)
export async function shownDevicesExpr(base) {
  const config = await (await fetch(base + "/api/config")).json();
  const members = Object.fromEntries((config.groups || []).map(g => [g.id, g.members.length]));
  return `(document.querySelectorAll(".card[data-n]").length + [...document.querySelectorAll(".card[data-g]")].reduce((s, c) => s + (${JSON.stringify(members)}[c.dataset.g.replace(/^g:/, "")] || 0), 0))`;
}

// matterWs: start the helper without --demo, connected to that Matter server (e.g. one from startDemoServer)
export async function startStack({ port = 5691, lan = false, demoEnv = {}, matterWs = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mv-test-"));
  const db = path.join(dir, "viewer-data.sqlite");
  const procs = [];
  const run = (args, env, ready) => new Promise((resolve, reject) => {
    const p = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    procs.push(p); let out = "";
    const t = setTimeout(() => reject(new Error(`${args[0]} did not start:\n${out}`)), 15000);
    const on = d => { out += d; if (ready.test(out)) { clearTimeout(t); resolve(() => out); } };
    p.stdout.on("data", on); p.stderr.on("data", on);
    p.on("exit", c => { clearTimeout(t); reject(new Error(`${args[0]} exited (${c}):\n${out}`)); });
  });
  const stop = () => { procs.forEach(p => { p.removeAllListeners("exit"); p.kill(); }); fs.rmSync(dir, { recursive: true, force: true }); };
  try {
    const helperOut = await run([path.join(APP, "matter-viewer-server.mjs"), ...(matterWs ? ["--matter-ws", matterWs] : ["--demo"]), "--port", String(port), "--db", db,
      ...(lan ? ["--lan"] : [])], demoEnv, /ready →/);
    const password = helperOut().match(/shown only now\): (\S+)/)?.[1] || null;
    return { url: `http://localhost:${port}`, port, password, db, stop, log: helperOut };
  } catch (e) { stop(); throw e; }
}

// first non-internal IPv4 address of this machine (to test access from "another device")
export const lanAddress = () => Object.values(os.networkInterfaces()).flat().find(a => a && !a.internal && a.family === "IPv4")?.address || null;

// The simulated Matter server on its own (what --demo starts). Resolves to { url, stop }.
export function startDemoServer() {
  const p = spawn(process.execPath, [path.join(APP, "demo", "matter-demo.mjs")], { env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "inherit"] });
  return new Promise((resolve, reject) => {
    let out = "";
    p.stdout.on("data", d => { out += d; const m = out.match(/ws:\/\/\S+/); if (m) resolve({ url: m[0], stop: () => p.kill() }); });
    p.on("exit", c => reject(new Error("demo server exited with code " + c)));
  });
}
