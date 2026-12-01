// Takes the README screenshots from the simulated devices: node test/screenshots.mjs [outdir]
import fs from "node:fs";
import path from "node:path";
import { startStack } from "./harness.mjs";
import { launch } from "./cdp.mjs";

const out = path.resolve(process.argv[2] || "docs/screenshots");
fs.mkdirSync(out, { recursive: true });
const stack = await startStack({ port: 5695 });
const chrome = await launch();
const pause = ms => new Promise(r => setTimeout(r, ms));
const shot = name => path.join(out, name);

async function open(width, height, opts) {
  const page = await chrome.newPage();
  await page.viewport(width, height, opts);
  await page.goto(stack.url + "/");
  await page.waitFor(`(document.querySelectorAll(".card[data-n]").length + [...document.querySelectorAll(".card[data-g]")].reduce((s, c) => s + (groupById(c.dataset.g.replace(/^g:/, ""))?.members.length || 0), 0)) >= 13`);
  await pause(1500);                                    // history, battery and availability data
  await page.eval(`render(); 0`);
  // the screenshots show MatterEye as it looks with real devices
  await page.eval(`document.head.insertAdjacentHTML("beforeend", "<style>#demochip{display:none!important}</style>"); 0`);
  return page;
}
// clicks an element inside the page (the page handles clicks by delegation)
const click = (page, sel) => page.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error("missing ${sel.replace(/"/g, "'")}"); e.click(); })()`);
const rect = (page, sel, pad = 0) => page.eval(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();
  return { x: Math.max(0, r.left - ${pad}), y: Math.max(0, r.top - ${pad}), width: r.width + ${2 * pad}, height: r.height + ${2 * pad} }; })()`);

try {
  // 1. dashboard, dark
  let page = await open(1360, 900, { dark: true });
  await page.screenshot(shot("dashboard-dark.png"));

  // 2. device panel with a history chart (light)
  page = await open(1360, 900, { dark: false });
  await click(page, '.card[data-n="4"]'); await pause(1500);
  await page.screenshot(shot("device-history.png"));

  // 3. a pinned Thread link tooltip on its card (dark)
  page = await open(1360, 900, { dark: true });
  await click(page, '.card[data-n="2"] [data-nt="thread"]'); await pause(500);
  const card = await rect(page, '.card[data-n="2"]'), tip = await rect(page, "#battip");
  const x = Math.max(0, Math.min(card.x, tip.x) - 16), y = Math.max(0, Math.min(card.y, tip.y) - 16);
  await page.screenshot(shot("thread-tooltip.png"), { x, y, width: Math.max(card.x + card.width, tip.x + tip.width) - x + 16, height: Math.max(card.y + card.height, tip.y + tip.height) - y + 16 });

  // 4. Thread network view (light)
  page = await open(1360, 900, { dark: false });
  await click(page, '[data-act="view"][data-v="thread"]'); await pause(2500);
  await page.screenshot(shot("thread-network.png"));

  // 5. phone (light and dark)
  for (const dark of [false, true]) {
    page = await open(390, 844, { mobile: true, scale: 2, dark });
    await page.screenshot(shot(`phone-${dark ? "dark" : "light"}.png`));
  }
  console.log("screenshots in", out);
} finally { await chrome.close(); stack.stop(); }
