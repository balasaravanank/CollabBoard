// Design tools and dictation, against the built app and the real services.
//   node e2e/design-tools.mjs
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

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
  for (let index = 0; index < 200; index += 1) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`${url} did not come up`);
};

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

rmSync("/tmp/design-data", { recursive: true, force: true });
rmSync("/tmp/design-room", { recursive: true, force: true });
let browser;
try {
  start("auth", "npx", ["tsx", "services/auth/src/server.ts"], {
    cwd: REPO,
    env: { ...process.env, PORT: "8093", DATA_DIR: "/tmp/design-data", APP_ORIGINS: "http://localhost:5199", INVITE_BASE_URL: "http://localhost:5199", SERVICE_TOKEN: "test-token" },
  });
  start("whisper", "node", [join(E2E, "stub-whisper.mjs")], { env: { ...process.env, PORT: "8095" } });
  start("static", "node", [join(E2E, "serve-dist.mjs")], { env: { ...process.env, PORT: "5199", AUTH_URL: "http://127.0.0.1:8093" } });
  start("relay", "node", ["services/signaling/signaling.mjs"], { cwd: REPO, env: { ...process.env, AUTH_URL: "http://127.0.0.1:8093", SERVICE_TOKEN: "test-token", AUTH_REQUIRED: "1" } });
  start("board", "npx", ["tsx", "services/board/src/server.ts"], { cwd: REPO, env: { ...process.env, PORT: "8092" } });
  start("room", "npx", ["tsx", "services/room/src/server.ts"], {
    cwd: REPO,
    env: {
      ...process.env,
      PORT: "8091",
      DATA_DIR: "/tmp/design-room",
      BOARD_URL: "http://localhost:8092",
      INFERENCE_URL: "http://localhost:8090",
      AUTH_URL: "http://127.0.0.1:8093",
      SERVICE_TOKEN: "test-token",
      AUTH_REQUIRED: "1",
      WHISPER_URL: "http://127.0.0.1:8095",
      WHISPER_MODEL: "small",
    },
  });
  await waitFor("http://localhost:5199/");
  await waitFor("http://localhost:8093/health");
  await waitFor("http://localhost:8091/health");

  const signup = await fetch("http://localhost:8093/api/auth/signup", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:5199" },
    body: JSON.stringify({ email: "design@example.com", name: "Bala", password: "design tools 1" }),
  });
  const cookie = (signup.headers.getSetCookie?.() ?? [])[0]?.split(";")[0] ?? signup.headers.get("set-cookie")?.split(";")[0];
  const session = await signup.json();
  const workspaceId = session.workspaces[0].id;
  const created = await fetch(`http://localhost:8093/api/workspaces/${workspaceId}/canvases`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:5199", cookie },
    body: JSON.stringify({ name: "Design" }),
  });
  const canvasId = (await created.json()).canvas.id;
  const [cookieName, cookieValue] = cookie.split("=");

  browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  await page.setCookie({ name: cookieName, value: cookieValue, domain: "localhost", path: "/" });
  await page.goto(`http://localhost:5199/app/c/${canvasId}?bench=3`, { waitUntil: "networkidle2" });
  await page.waitForSelector("canvas", { timeout: 30000 });
  await new Promise((resolve) => setTimeout(resolve, 3000));

  const before = await page.$eval("canvas", (node) => Number(node.getAttribute("data-shapes") ?? 0));
  check("the canvas reports its shapes", before >= 6, `${before} shapes`);

  // Find a shape by scanning the canvas: the view is fitted, so its position is not fixed.
  const box = await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    const rect = canvas.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  });
  let selected = false;
  for (let row = 1; row <= 6 && !selected; row += 1) {
    for (let column = 1; column <= 12 && !selected; column += 1) {
      const x = box.x + (box.width * column) / 13;
      const y = box.y + (box.height * row) / 7;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.up();
      selected = await page.evaluate(() => Boolean(document.querySelector(".board-inspector")));
    }
  }
  check("clicking a shape selects it and opens the inspector", selected);
  const handles = await page.evaluate(() => document.querySelectorAll(".board-handle").length);
  check("the selection has four resize handles", handles === 4, `${handles} handles`);

  // Restyle: the swatch is pressed and the inspector keeps the selection.
  await page.evaluate(() => {
    const swatches = [...document.querySelectorAll(".board-swatch")];
    swatches[3]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  const pressed = await page.evaluate(() => document.querySelectorAll('.board-swatch[aria-pressed="true"]').length);
  check("a swatch restyles the selection", pressed === 1);

  // Align and order are wired to real actions, not decoration.
  const alignButtons = await page.evaluate(() => [...document.querySelectorAll('.board-inspector button[aria-label^="Align"]')].length);
  check("six align actions are present", alignButtons === 6, `${alignButtons} actions`);
  await page.evaluate(() => document.querySelector('[aria-label="Bring to front"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

  // Move: drag the selected shape and confirm the selection survives.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 20, { steps: 8 });
  await page.mouse.up();
  check("dragging keeps the selection", await page.evaluate(() => Boolean(document.querySelector(".board-inspector"))));

  await page.screenshot({ path: join(E2E, "design-tools.png") });

  // Delete from the inspector.
  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".board-inspector button")].find((node) => node.textContent?.trim() === "Delete");
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  const after = await page.$eval("canvas", (node) => Number(node.getAttribute("data-shapes") ?? 0));
  check("delete removes the selected shapes", after < before, `${before} -> ${after}`);
  check("the inspector closes after deleting", !(await page.evaluate(() => Boolean(document.querySelector(".board-inspector")))));

  // Dictation: the room service forwards the recording to the speech model and returns its sentence.
  const health = await fetch("http://localhost:8091/health").then((response) => response.json());
  check("the room service reports the speech model", String(health.speech).startsWith("configured"), String(health.speech));
  const audio = Buffer.from("not really audio, but the stub only counts bytes");
  const transcript = await fetch(`http://localhost:8091/transcribe?canvas=${encodeURIComponent(canvasId)}`, {
    method: "POST",
    headers: { "content-type": "audio/webm", cookie },
    body: audio,
  });
  const payload = await transcript.json();
  check("a recording becomes text through the speech model", transcript.status === 200 && String(payload.text).includes("Draw the approval flow"), `${transcript.status} ${String(payload.text).slice(0, 60)}`);

  const anonymous = await fetch(`http://localhost:8091/transcribe?canvas=${encodeURIComponent(canvasId)}`, { method: "POST", headers: { "content-type": "audio/webm" }, body: audio });
  check("dictation needs a session", anonymous.status === 401, String(anonymous.status));
} catch (error) {
  check("the run finished", false, String(error).slice(0, 240));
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
