// The path a stranger walks: landing, sign up, workspace, canvas, invite, second person, same board.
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
  child.stderr.on("data", (data) => {
    const text = String(data);
    if (!/Debugger|DevTools|dbus|Fontconfig/.test(text)) process.stderr.write(`[${name}!] ${text}`);
  });
  children.push(child);
  return child;
};
const waitFor = async (url) => {
  for (let i = 0; i < 200; i += 1) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${url} did not come up`);
};

rmSync("/tmp/flow-data", { recursive: true, force: true });
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

let browser;
try {
  start("auth", "npx", ["tsx", "services/auth/src/server.ts"], {
    cwd: REPO,
    env: { ...process.env, PORT: "8093", DATA_DIR: "/tmp/flow-data", APP_ORIGINS: "http://localhost:5199", INVITE_BASE_URL: "http://localhost:5199", SERVICE_TOKEN: "test-token" },
  });
  start("model", "node", [join(E2E, "mock-llm.mjs")]);
  start("static", "node", [join(E2E, "serve-dist.mjs")], { env: { ...process.env, PORT: "5199", AUTH_URL: "http://127.0.0.1:8093" } });
  start("relay", "node", ["services/signaling/signaling.mjs"], { cwd: REPO, env: { ...process.env, AUTH_URL: "http://127.0.0.1:8093", SERVICE_TOKEN: "test-token", AUTH_REQUIRED: "1" } });
  start("board", "npx", ["tsx", "services/board/src/server.ts"], { cwd: REPO, env: { ...process.env, PORT: "8092" } });
  start("room", "npx", ["tsx", "services/room/src/server.ts"], {
    cwd: REPO,
    env: { ...process.env, PORT: "8091", DATA_DIR: "/tmp/flow-room", BOARD_URL: "http://localhost:8092", INFERENCE_URL: "http://localhost:8090", AUTH_URL: "http://127.0.0.1:8093", SERVICE_TOKEN: "test-token", AUTH_REQUIRED: "1" },
  });

  await waitFor("http://localhost:5199/");
  await waitFor("http://localhost:8093/health");
  await waitFor("http://localhost:8091/health");
  check("every service answers", true);

  browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });

  const errors = [];
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("response", (response) => {
    if (response.url().includes("/api/")) console.log(`[api] ${response.request().method()} ${response.status()} ${new URL(response.url()).pathname}`);
  });

  await page.goto("http://localhost:5199/", { waitUntil: "networkidle2" });
  await page.waitForSelector(".landing-wordmark", { timeout: 15000 });
  const heroText = await page.$eval(".landing-wordmark", (node) => node.textContent);
  check("the landing page is at /", heroText === "CollabBoard", heroText ?? "");
  await page.screenshot({ path: join(E2E, "flow-landing.png"), fullPage: false });

  await page.click(".landing-hero button");
  await page.waitForFunction(() => window.location.pathname === "/login", { timeout: 10000 });
  check("the hero button goes to sign in", true, page.url());
  // The first person on a new server has no invite; they reach sign-up from the sign-in page.
  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.includes("Create an account"));
    button?.click();
  });
  await page.waitForFunction(() => window.location.pathname === "/signup", { timeout: 10000 });

  await page.waitForSelector('input[autocomplete="name"]', { timeout: 10000 });
  await page.type('input[autocomplete="name"]', "Bala");
  await page.type('input[type="email"]', "bala@example.com");
  await page.type('input[type="password"]', "correct horse 7");
  const workspaceField = await page.$('input[placeholder="Studio"]');
  if (workspaceField) await workspaceField.type("Studio");
  await page.click('button[type="submit"]');
  try {
    await page.waitForFunction(() => window.location.pathname === "/app", { timeout: 20000 });
  } catch (problem) {
    const state = await page.evaluate(() => ({ path: window.location.pathname, text: document.body.innerText.slice(0, 400), disabled: document.querySelector('button[type="submit"]')?.disabled }));
    console.log("[debug] after submit", JSON.stringify(state));
    throw problem;
  }
  await page.waitForSelector(".app-section-head h1", { timeout: 15000 });
  const heading = await page.$eval(".app-section-head h1", (node) => node.textContent);
  check("sign up lands in the workspace", heading === "Canvases", heading ?? "");
  await page.screenshot({ path: join(E2E, "flow-workspace-empty.png") });

  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.includes("New canvas"));
    button?.click();
  });
  await page.waitForSelector(".ui-dialog", { timeout: 10000 });
  await page.type(".ui-dialog input", "Onboarding flow");
  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".ui-dialog button")].find((node) => node.textContent?.includes("Create canvas"));
    button?.click();
  });
  await page.waitForFunction(() => window.location.pathname.startsWith("/app/c/"), { timeout: 20000 });
  const canvasUrl = page.url();
  check("creating a canvas opens it at its own URL", true, canvasUrl);
  await new Promise((resolve) => setTimeout(resolve, 2500));
  await page.screenshot({ path: join(E2E, "flow-canvas.png") });

  await page.goto("http://localhost:5199/app", { waitUntil: "networkidle2" });
  await page.waitForSelector(".app-section", { timeout: 15000 });
  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.includes("Create link"));
    button?.click();
  });
  await page.waitForSelector(".app-invite-actions", { timeout: 10000 });
  const inviteUrl = await page.$eval('input[readonly]', (node) => node.value);
  check("an owner can mint an invite link", inviteUrl.startsWith("http://localhost:5199/invite/"), inviteUrl);
  await page.screenshot({ path: join(E2E, "flow-workspace.png") });

  // A second person, in a separate browser profile, through the invite link.
  const guestContext = await browser.createBrowserContext();
  const guest = await guestContext.newPage();
  await guest.setViewport({ width: 1366, height: 900 });
  guest.on("pageerror", (error) => errors.push(`guest: ${String(error)}`));
  await guest.goto(inviteUrl, { waitUntil: "networkidle2" });
  await guest.waitForSelector(".auth-title", { timeout: 15000 });
  const inviteTitle = await guest.$eval(".auth-title", (node) => node.textContent);
  check("the invite link names the workspace", inviteTitle?.includes("Studio") ?? false, inviteTitle ?? "");
  await guest.screenshot({ path: join(E2E, "flow-invite.png") });

  await guest.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.includes("Create an account and join"));
    button?.click();
  });
  await guest.waitForFunction(() => window.location.pathname === "/signup", { timeout: 10000 });
  await guest.waitForSelector('input[autocomplete="name"]', { timeout: 10000 });
  await guest.type('input[autocomplete="name"]', "Friend");
  await guest.type('input[type="email"]', "friend@example.com");
  await guest.type('input[type="password"]', "another pass 9");
  await guest.click('button[type="submit"]');
  await guest.waitForFunction(() => window.location.pathname === "/app", { timeout: 20000 });
  const guestHeading = await guest.$eval(".app-section-head h1", (node) => node.textContent).catch(() => null);
  check("signing up through the invite lands in the same workspace", guestHeading === "Canvases", guestHeading ?? "");

  await guest.goto(canvasUrl, { waitUntil: "networkidle2" });
  await new Promise((resolve) => setTimeout(resolve, 4000));
  await guest.screenshot({ path: join(E2E, "flow-guest-canvas.png") });

  // Presence: the first person should now see a second person in the room.
  await new Promise((resolve) => setTimeout(resolve, 4000));
  const avatars = await page.evaluate(() => document.querySelectorAll(".avatar-chip, .ui-avatar").length);
  check("the first person sees the second join", avatars >= 2, `${avatars} avatars`);

  // A canvas URL opened cold, with no client-side history, has to load the canvas itself.
  const cold = await browser.createBrowserContext();
  const coldPage = await cold.newPage();
  await coldPage.setViewport({ width: 1366, height: 900 });
  await coldPage.goto("http://localhost:5199/login", { waitUntil: "networkidle2" });
  await coldPage.type('input[type="email"]', "bala@example.com");
  await coldPage.type('input[type="password"]', "correct horse 7");
  await coldPage.click('button[type="submit"]');
  await coldPage.waitForFunction(() => window.location.pathname === "/app", { timeout: 20000 });
  await coldPage.goto(canvasUrl, { waitUntil: "networkidle2" });
  await new Promise((resolve) => setTimeout(resolve, 3000));
  const coldPath = new URL(coldPage.url()).pathname;
  const coldShell = await coldPage.$(".shell, .shell-top");
  check("a canvas URL opened cold loads the canvas", coldPath.startsWith("/app/c/") && Boolean(coldShell), `${coldPath} shell=${Boolean(coldShell)}`);
  await coldPage.screenshot({ path: join(E2E, "flow-cold-canvas.png") });

  const signedOut = await browser.createBrowserContext();
  const anonymous = await signedOut.newPage();
  await anonymous.goto("http://localhost:5199/app", { waitUntil: "networkidle2" });
  await new Promise((resolve) => setTimeout(resolve, 800));
  const anonymousPath = new URL(anonymous.url()).pathname;
  check("a signed-out visit to /app goes to sign in", anonymousPath === "/login", anonymousPath);

  check("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));

  await page.screenshot({ path: join(E2E, "flow-final.png") });
} catch (error) {
  check("the flow ran to the end", false, String(error).slice(0, 300));
} finally {
  if (browser) await browser.close();
  for (const child of children) {
    try {
      process.kill(-child.pid);
    } catch {
      child.kill("SIGKILL");
    }
  }
}
const failed = results.filter((entry) => !entry.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
