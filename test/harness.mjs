// Starts the simulated Matter server and the helper on test ports with a seeded throwaway database.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function startStack({ mockPort = 5690, port = 5691, lan = false, mockEnv = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mv-test-"));
  const db = path.join(dir, "viewer-data.sqlite");
  execFileSync(process.execPath, [path.join(ROOT, "test/seed.mjs"), db]);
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
    await run(["test/mock-matter.mjs"], { PORT: String(mockPort), ...mockEnv }, /simulated Matter server/);
    const helperOut = await run(["matter-viewer-server.mjs", "--matter-ws", `ws://localhost:${mockPort}/ws`, "--port", String(port), "--db", db,
      ...(lan ? ["--lan"] : [])], {}, /ready →/);
    const password = helperOut().match(/shown only now\): (\S+)/)?.[1] || null;
    return { url: `http://localhost:${port}`, port, password, stop, log: helperOut };
  } catch (e) { stop(); throw e; }
}

// first non-internal IPv4 address of this machine (to test access from "another device")
export const lanAddress = () => Object.values(os.networkInterfaces()).flat().find(a => a && !a.internal && a.family === "IPv4")?.address || null;
