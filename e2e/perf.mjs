// Production-build numbers: first load, paint, main-thread blocking, and frame time on a 1000-node board.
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
    if (!/Debugger|DevTools|dbus|Fontconfig|Experimental|trace-warnings/.test(text)) process.stderr.write(`[${name}!] ${text}`);
  });
  children.push(child);
  return child;
};
const waitFor = async (url) => {
  for (let i = 0; i < 200; i += 1) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(url);
};

rmSync("/tmp/perf-data", { recursive: true, force: true });
let browser;
try {
  start("auth", "npx", ["tsx", "services/auth/src/server.ts"], {
    cwd: REPO,
    env: { ...process.env, PORT: "8093", DATA_DIR: "/tmp/perf-data", APP_ORIGINS: "http://localhost:5199", INVITE_BASE_URL: "http://localhost:5199", SERVICE_TOKEN: "test-token" },
  });
  start("static", "node", [join(E2E, "serve-dist.mjs")], { env: { ...process.env, PORT: "5199", AUTH_URL: "http://127.0.0.1:8093" } });
  start("relay", "node", ["services/signaling/signaling.mjs"], { cwd: REPO, env: { ...process.env, AUTH_URL: "http://127.0.0.1:8093", SERVICE_TOKEN: "test-token", AUTH_REQUIRED: "1" } });
  start("board", "npx", ["tsx", "services/board/src/server.ts"], { cwd: REPO, env: { ...process.env, PORT: "8092" } });
  start("room", "npx", ["tsx", "services/room/src/server.ts"], {
    cwd: REPO,
    env: { ...process.env, PORT: "8091", DATA_DIR: "/tmp/perf-room", BOARD_URL: "http://localhost:8092", INFERENCE_URL: "http://localhost:8090", AUTH_URL: "http://127.0.0.1:8093", SERVICE_TOKEN: "test-token", AUTH_REQUIRED: "1" },
  });
  await waitFor("http://localhost:5199/");
  await waitFor("http://localhost:8093/health");

  // An account and a canvas, made through the API so the browser starts signed in.
  const signup = await fetch("http://localhost:8093/api/auth/signup", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:5199" },
    body: JSON.stringify({ email: "perf@example.com", name: "Perf", password: "performance 1" }),
  });
  const cookie = (signup.headers.getSetCookie?.() ?? [])[0]?.split(";")[0] ?? signup.headers.get("set-cookie")?.split(";")[0];
  const session = await signup.json();
  const workspaceId = session.workspaces[0].id;
  const created = await fetch(`http://localhost:8093/api/workspaces/${workspaceId}/canvases`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:5199", cookie },
    body: JSON.stringify({ name: "Bench" }),
  });
  const canvasId = (await created.json()).canvas.id;

  browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
  const [name, value] = cookie.split("=");

  // First load: the landing page, throttled 4x, cold cache.
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  await page.setCacheEnabled(false);
  const client = await page.createCDPSession();
  await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.evaluateOnNewDocument(() => {
    window.__perf = { lcp: 0, longTasks: 0 };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__perf.lcp = Math.max(window.__perf.lcp, entry.startTime);
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__perf.longTasks += Math.max(0, entry.duration - 50);
    }).observe({ type: "longtask", buffered: true });
  });
  await page.goto("http://localhost:5199/", { waitUntil: "networkidle2" });
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const landing = await page.evaluate(() => {
    const paint = performance.getEntriesByType("paint");
    const fcp = paint.find((entry) => entry.name === "first-contentful-paint")?.startTime ?? 0;
    const nav = performance.getEntriesByType("navigation")[0];
    const resources = performance.getEntriesByType("resource").filter((entry) => entry.initiatorType === "script" || entry.initiatorType === "link" || entry.initiatorType === "css");
    const js = resources.filter((entry) => entry.name.endsWith(".js"));
    const css = resources.filter((entry) => entry.name.endsWith(".css"));
    const sum = (list) => list.reduce((total, entry) => total + (entry.transferSize || entry.encodedBodySize || 0), 0);
    return {
      fcp: Math.round(fcp),
      lcp: Math.round(window.__perf.lcp),
      domContentLoaded: Math.round(nav?.domContentLoadedEventEnd ?? 0),
      load: Math.round(nav?.loadEventEnd ?? 0),
      blockingMs: Math.round(window.__perf.longTasks),
      jsBytes: sum(js),
      cssBytes: sum(css),
      jsFiles: js.map((entry) => `${entry.name.split("/").pop()} ${Math.round((entry.transferSize || entry.encodedBodySize || 0) / 1024)}KB`),
    };
  });

  // The canvas: a thousand nodes, then a real drag, with frame times measured in the page.
  await page.setCookie({ name, value, domain: "localhost", path: "/" });
  await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await page.goto(`http://localhost:5199/app/c/${canvasId}?bench=1000`, { waitUntil: "networkidle2" });
  await page.waitForSelector("canvas", { timeout: 30000 });
  await new Promise((resolve) => setTimeout(resolve, 4000));
  const nodeCount = await page.evaluate(() => document.querySelectorAll("canvas").length);

  const box = await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  });

  const frames = await page.evaluate(async (box) => {
    const deltas = [];
    let last = performance.now();
    let running = true;
    const tick = () => {
      const now = performance.now();
      deltas.push(now - last);
      last = now;
      if (running) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);

    const target = document.querySelector("canvas");
    const startX = box.x + box.width / 2;
    const startY = box.y + box.height / 2;
    const fire = (type, x, y) => {
      target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: 1, buttons: type === "pointerup" ? 0 : 1, isPrimary: true }));
    };
    fire("pointerdown", startX, startY);
    for (let step = 1; step <= 180; step += 1) {
      fire("pointermove", startX + step * 1.5, startY + Math.sin(step / 12) * 40);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    fire("pointerup", startX + 270, startY);
    running = false;
    await new Promise((resolve) => setTimeout(resolve, 100));
    deltas.shift();
    deltas.sort((a, b) => a - b);
    const at = (q) => deltas[Math.min(deltas.length - 1, Math.floor(deltas.length * q))];
    return { samples: deltas.length, median: Math.round(at(0.5) * 10) / 10, p95: Math.round(at(0.95) * 10) / 10, worst: Math.round(deltas[deltas.length - 1] * 10) / 10 };
  }, box);

  // Four more people on the same canvas, so the drag is measured with five peers rather than one.
  const peerPages = [];
  for (let index = 0; index < 4; index += 1) {
    const invite = await fetch(`http://localhost:8093/api/workspaces/${workspaceId}/invites`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:5199", cookie },
      body: "{}",
    }).then((response) => response.json());
    const signupPeer = await fetch("http://localhost:8093/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:5199" },
      body: JSON.stringify({ email: `peer${index}@example.com`, name: `Peer ${index + 1}`, password: "peer password 1", invite: invite.token }),
    });
    const peerCookie = (signupPeer.headers.getSetCookie?.() ?? [])[0]?.split(";")[0];
    const [peerName, peerValue] = peerCookie.split("=");
    const context = await browser.createBrowserContext();
    const peerPage = await context.newPage();
    await peerPage.setViewport({ width: 1366, height: 900 });
    await peerPage.setCookie({ name: peerName, value: peerValue, domain: "localhost", path: "/" });
    await peerPage.goto(`http://localhost:5199/app/c/${canvasId}?bench=1000`, { waitUntil: "networkidle2" });
    await peerPage.waitForSelector("canvas", { timeout: 30000 });
    peerPages.push(peerPage);
  }
  await new Promise((resolve) => setTimeout(resolve, 8000));
  const peersSeen = await page.evaluate(() => document.querySelectorAll(".ui-avatar").length);
  const peerViews = [];
  for (const peerPage of peerPages) {
    peerViews.push(
      await peerPage.evaluate(() => ({
        avatars: document.querySelectorAll(".ui-avatar").length,
        path: window.location.pathname,
        signedIn: Boolean(document.querySelector(".shell-top")),
      })),
    );
  }
  console.log("[peers]", JSON.stringify({ peersSeen, peerViews }));

  const framesWithPeers = await page.evaluate(async (box) => {
    const deltas = [];
    let last = performance.now();
    let running = true;
    const tick = () => {
      const now = performance.now();
      deltas.push(now - last);
      last = now;
      if (running) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const target = document.querySelector("canvas");
    const startX = box.x + box.width / 2;
    const startY = box.y + box.height / 2;
    const fire = (type, x, y) => {
      target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: 1, buttons: type === "pointerup" ? 0 : 1, isPrimary: true }));
    };
    fire("pointerdown", startX, startY);
    for (let step = 1; step <= 180; step += 1) {
      fire("pointermove", startX + step * 1.5, startY + Math.sin(step / 12) * 40);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    fire("pointerup", startX + 270, startY);
    running = false;
    await new Promise((resolve) => setTimeout(resolve, 100));
    deltas.shift();
    deltas.sort((a, b) => a - b);
    const at = (q) => deltas[Math.min(deltas.length - 1, Math.floor(deltas.length * q))];
    return { samples: deltas.length, median: Math.round(at(0.5) * 10) / 10, p95: Math.round(at(0.95) * 10) / 10, worst: Math.round(deltas[deltas.length - 1] * 10) / 10 };
  }, box);

  // Does someone else's cursor re-render the board or the lists? Count renders across 40 remote moves.
  const before = await page.evaluate(() => ({ ...(window.__cbRender ?? {}) }));
  for (const peerPage of peerPages) {
    const peerBox = await peerPage.evaluate(() => {
      const canvas = document.querySelector("canvas");
      const rect = canvas.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    });
    for (let step = 0; step < 10; step += 1) {
      await peerPage.mouse.move(peerBox.x + 200 + step * 12, peerBox.y + 200 + step * 6);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 900));
  const after = await page.evaluate(() => ({ ...(window.__cbRender ?? {}) }));

  console.log(
    JSON.stringify(
      {
        landing,
        canvas: { nodeCount, frames, framesWithPeers, peersSeen, renders: { before, after } },
      },
      null,
      2,
    ),
  );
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
process.exit(0);
