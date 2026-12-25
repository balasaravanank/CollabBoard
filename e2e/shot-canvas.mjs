// A signed-in screenshot of a canvas, for checking the shell's arrangement.
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import puppeteer from "puppeteer-core";

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Every path in the harness is relative to the repository root, so it runs from a fresh checkout with
// `npm run e2e:flow` and no editing.
const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const E2E = join(REPO, "e2e");
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const children = [];
const start = (name, command, args, options = {}) => {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], detached: true, ...options });
  child.stdout.on("data", () => {});
  child.stderr.on("data", (d) => { const t = String(d); if (!/Debugger|DevTools|dbus|Fontconfig|Experimental|trace-warnings/.test(t)) process.stderr.write(`[${name}!] ${t}`); });
  children.push(child);
  return child;
};
const waitFor = async (url) => { for (let i = 0; i < 200; i += 1) { try { if ((await fetch(url)).ok) return; } catch {} await new Promise((r) => setTimeout(r, 200)); } throw new Error(url); };
rmSync("/tmp/shot-data", { recursive: true, force: true });
let browser;
try {
  start("auth", "npx", ["tsx", "services/auth/src/server.ts"], { cwd: REPO, env: { ...process.env, PORT: "8093", DATA_DIR: "/tmp/shot-data", APP_ORIGINS: "http://localhost:5199", INVITE_BASE_URL: "http://localhost:5199", SERVICE_TOKEN: "test-token" } });
  start("static", "node", [join(E2E, "serve-dist.mjs")], { env: { ...process.env, PORT: "5199", AUTH_URL: "http://127.0.0.1:8093" } });
  start("relay", "node", ["services/signaling/signaling.mjs"], { cwd: REPO, env: { ...process.env, AUTH_URL: "http://127.0.0.1:8093", SERVICE_TOKEN: "test-token", AUTH_REQUIRED: "1" } });
  start("board", "npx", ["tsx", "services/board/src/server.ts"], { cwd: REPO, env: { ...process.env, PORT: "8092" } });
  start("room", "npx", ["tsx", "services/room/src/server.ts"], { cwd: REPO, env: { ...process.env, PORT: "8091", DATA_DIR: "/tmp/shot-room", BOARD_URL: "http://localhost:8092", INFERENCE_URL: "http://localhost:8090", AUTH_URL: "http://127.0.0.1:8093", SERVICE_TOKEN: "test-token", AUTH_REQUIRED: "1" } });
  await waitFor("http://localhost:5199/"); await waitFor("http://localhost:8093/health");
  const signup = await fetch("http://localhost:8093/api/auth/signup", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:5199" }, body: JSON.stringify({ email: "shot@example.com", name: "Bala", password: "screenshot 1" }) });
  const cookie = (signup.headers.getSetCookie?.() ?? [])[0]?.split(";")[0] ?? signup.headers.get("set-cookie")?.split(";")[0];
  const session = await signup.json();
  const workspaceId = session.workspaces[0].id;
  const created = await fetch(`http://localhost:8093/api/workspaces/${workspaceId}/canvases`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:5199", cookie }, body: JSON.stringify({ name: "Onboarding flow" }) });
  const canvasId = (await created.json()).canvas.id;
  const [name, value] = cookie.split("=");
  browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  await page.setCookie({ name, value, domain: "localhost", path: "/" });
  page.on("console", (message) => {
    if (message.text().includes("[board]")) console.log(message.text());
  });
  await page.goto(`http://localhost:5199/app/c/${canvasId}?bench=6`, { waitUntil: "networkidle2" });
  await page.waitForSelector("canvas", { timeout: 30000 });
  await new Promise((r) => setTimeout(r, 4500));
  await page.screenshot({ path: join(E2E, "shell-layout.png") });
  const layout = await page.evaluate(() => {
    const box = (selector) => { const node = document.querySelector(selector); if (!node) return null; const rect = node.getBoundingClientRect(); return { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) }; };
    return { tree: box(".shell-side"), conversations: box(".conversations"), main: box(".shell-main"), composer: box(".canvas-rail"), stage: box(".canvas-stage") };
  });
  console.log(JSON.stringify(layout));
} finally {
  if (browser) await browser.close();
  for (const c of children) { try { process.kill(-c.pid); } catch { c.kill("SIGKILL"); } }
}
process.exit(0);
