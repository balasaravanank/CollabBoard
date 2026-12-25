// Dumps the computed value of every owned token from the live page, next to the value it should be.
import { spawn } from "node:child_process";
import puppeteer from "puppeteer-core";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Paths relative to the repository, so this runs from a fresh checkout with `npm run e2e:tokens`.
const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const child = spawn("node", [join(REPO, "e2e/serve-dist.mjs")], { stdio: "ignore", detached: true, env: { ...process.env, PORT: "5199" } });
const EXPECTED = {
  "--ink": "#1b1b19",
  "--muted": "#6b6b66",
  "--faint": "#9a9a94",
  "--border": "#e7e6e2",
  "--border-strong": "#d6d5d0",
  "--accent": "#2f6fed",
  "--surface-canvas": "#fbfbfa",
  "--surface-panel": "#ffffff",
  "--surface-sunken": "#f4f4f2",
  "--font-sans": "Switzer",
  "--radius-control": "6px",
  "--radius-card": "10px",
  "--shadow-2": "0 4px 12px",
};
let browser;
let bad = 0;
try {
  for (let i = 0; i < 80; i += 1) {
    try { if ((await fetch("http://localhost:5199/")).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
  const page = await browser.newPage();
    await page.goto("http://localhost:5199/design", { waitUntil: "networkidle2" });
  await page.waitForSelector(".ds-page");
  await new Promise((r) => setTimeout(r, 800));
  const values = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const names = ["--ink", "--muted", "--faint", "--border", "--border-strong", "--accent", "--surface-canvas", "--surface-panel", "--surface-sunken", "--font-sans", "--radius-control", "--radius-card", "--shadow-2"];
    const out = {};
    for (const name of names) out[name] = style.getPropertyValue(name).trim();
    out.bodyColour = getComputedStyle(document.body).backgroundColor;
    out.bodyFont = getComputedStyle(document.body).fontFamily;
    return out;
  });
  console.log("[tokens] live values");
  for (const [name, expected] of Object.entries(EXPECTED)) {
    const actual = String(values[name] ?? "");
    const ok = actual.toLowerCase().includes(expected.toLowerCase());
    if (!ok) bad += 1;
    console.log(`  ${ok ? "ok  " : "FAIL"} ${name.padEnd(18)} ${actual}${ok ? "" : `   expected to contain ${expected}`}`);
  }
  console.log(`[tokens] body background ${values.bodyColour}, font ${values.bodyFont}`);
} catch (error) {
  console.error("[tokens] FAIL:", error instanceof Error ? error.message : String(error));
  bad += 1;
} finally {
  if (browser) await browser.close();
  try { process.kill(-child.pid, "SIGKILL"); } catch {}
}
process.exit(bad === 0 ? 0 : 1);
