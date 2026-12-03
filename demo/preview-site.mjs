// Preview the GitHub Pages demo on this computer before a release:
//   npm run demo:web            builds site/ and serves it at http://localhost:5592/threadwatch/
// It is served under /threadwatch/ like on GitHub Pages. Ctrl+C stops it.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
const PORT = Number(process.env.PORT) || 5592;
const BASE = "/threadwatch/";
execFileSync(process.execPath, [path.join(ROOT, "demo/build-site.mjs"), SITE], { stdio: "inherit" });

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8" };
http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p === "/") { res.writeHead(302, { location: BASE }); return res.end(); }
  if (!p.startsWith(BASE)) { res.writeHead(404); return res.end("Not found"); }
  let file = path.join(SITE, p.slice(BASE.length));
  if (p.endsWith("/")) file = path.join(file, "index.html");
  if (!file.startsWith(SITE) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end("Not found"); }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, "127.0.0.1", () => console.log(`GitHub Pages demo preview → http://localhost:${PORT}${BASE}`));
