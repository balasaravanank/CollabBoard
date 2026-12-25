// Providers, end to end: keys stored encrypted, never returned, every provider drawing the same
// diagram, and no key in the room document, the logs or the browser.
import { spawn } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as Y from "yjs";

const REPO = "/workspace/build/collabboard-v2";
const PORT = 8135;
const BOARD_PORT = 8136;
const STUB_PORT = 8197;
const OWNER = "e2eownere2eownere2e0";
const BASE = `http://localhost:${PORT}`;
const KEYS = { openai: "sk-oai-test-1234", anthropic: "sk-ant-test-5678", google: "goog-test-9012" };

const children = [];
const logs = [];
const log = (...args) => console.log("[providers]", ...args);

function start(name, command, args, options = {}) {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], detached: true, ...options });
  child.stdout.on("data", (data) => {
    logs.push(String(data));
    process.stdout.write(`[${name}] ${data}`);
  });
  child.stderr.on("data", (data) => {
    logs.push(String(data));
    if (!/Debugger|DevTools|dbus/i.test(String(data))) process.stderr.write(`[${name}!] ${data}`);
  });
  children.push(child);
  return child;
}

async function waitFor(check, timeoutMs, label) {
  const started = Date.now();
  for (;;) {
    if (await check()) return;
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

function check(condition, message) {
  if (!condition) throw new Error(message);
}

async function readJob(jobId) {
  const stream = await fetch(`${BASE}/rooms/provider-test/jobs/${jobId}`);
  const reader = stream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let done = null;
  let error = null;
  for (;;) {
    const { value, done: ended } = await reader.read();
    if (ended) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";
    for (const block of blocks) {
      const event = /event: (.+)/.exec(block)?.[1]?.trim();
      const data = /data: (.+)/.exec(block)?.[1]?.trim();
      if (event === "done" && data) done = JSON.parse(data);
      if (event === "error" && data) error = JSON.parse(data).message;
    }
  }
  return { done, error };
}

let exitCode = 0;
const dataDir = await mkdtemp(path.join(tmpdir(), "collabboard-keys-"));
try {
  start("stub", "node", ["/workspace/build/e2e/stub-providers.mjs"], { env: { ...process.env, PORT: String(STUB_PORT) } });
  start("board", "npx", ["tsx", "services/board/src/server.ts"], { cwd: REPO, env: { ...process.env, PORT: String(BOARD_PORT) } });
  start("room", "npx", ["tsx", "services/room/src/server.ts"], {
    cwd: REPO,
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR: dataDir,
      BOARD_URL: `http://localhost:${BOARD_PORT}`,
      INFERENCE_URL: `http://localhost:${STUB_PORT}`,
      OPENAI_BASE_URL: `http://localhost:${STUB_PORT}`,
      ANTHROPIC_BASE_URL: `http://localhost:${STUB_PORT}`,
      GEMINI_BASE_URL: `http://localhost:${STUB_PORT}`,
    },
  });

  await waitFor(async () => {
    try {
      return (await fetch(`${BASE}/health`)).ok || (await fetch(`${BASE}/health`)).status === 200;
    } catch {
      return false;
    }
  }, 30000, "the room service");
  log("services up");

  // Nothing connected yet; local needs no key.
  const initial = await fetch(`${BASE}/providers`, { headers: { "x-collabboard-owner": OWNER } }).then((r) => r.json());
  check(initial.providers.find((p) => p.id === "openai").connected === false, "openai starts disconnected");
  check(initial.providers.find((p) => p.id === "local").connected === true, "local needs no key");

  // Save a key: the answer carries the hint, never the key.
  const savedRes = await fetch(`${BASE}/providers/openai`, {
    method: "PUT",
    headers: { "x-collabboard-owner": OWNER, "content-type": "application/json" },
    body: JSON.stringify({ key: KEYS.openai }),
  });
  const savedText = await savedRes.text();
  check(savedRes.status === 200, `save answered ${savedRes.status}`);
  check(!savedText.includes(KEYS.openai), "the key never comes back to the caller");
  check(savedText.includes("1234"), "the hint comes back");

  const listed = await fetch(`${BASE}/providers`, { headers: { "x-collabboard-owner": OWNER } }).then((r) => r.json());
  check(listed.providers.find((p) => p.id === "openai").hint === "1234", "the list shows the hint");
  check(!JSON.stringify(listed).includes(KEYS.openai), "the list never holds the key");

  // Testing a key makes a real call.
  const tested = await fetch(`${BASE}/providers/openai/test`, { headers: { "x-collabboard-owner": OWNER }, method: "POST" }).then((r) => r.json());
  check(tested.ok === true, `test failed: ${tested.message}`);
  log("test call:", tested.message);

  // A wrong key is refused with copy that names the cause.
  await fetch(`${BASE}/providers/anthropic`, {
    method: "PUT",
    headers: { "x-collabboard-owner": OWNER, "content-type": "application/json" },
    body: JSON.stringify({ key: "wrong-key-0000" }),
  });
  const badTest = await fetch(`${BASE}/providers/anthropic/test`, { headers: { "x-collabboard-owner": OWNER }, method: "POST" }).then((r) => r.json());
  check(badTest.ok === false, "a wrong key is not accepted");
  check(/refused/i.test(badTest.message), `the copy names the cause: ${badTest.message}`);
  log("wrong key:", badTest.message);

  // Connect the real test keys and draw one diagram per provider.
  for (const id of ["anthropic", "google"]) {
    await fetch(`${BASE}/providers/${id}`, {
      method: "PUT",
      headers: { "x-collabboard-owner": OWNER, "content-type": "application/json" },
      body: JSON.stringify({ key: KEYS[id] }),
    });
  }

  for (const provider of ["local", "openai", "anthropic", "google"]) {
    const start = await fetch(`${BASE}/rooms/provider-test/jobs`, {
      method: "POST",
      headers: { "x-collabboard-owner": OWNER, "content-type": "application/json" },
      body: JSON.stringify({ canvasId: `canvas-${provider}`, prompt: `how ${provider} draws`, provider }),
    }).then((r) => r.json());
    const { done, error } = await readJob(start.jobId);
    check(!error, `${provider} failed: ${error}`);
    check(done && done.nodes >= 4, `${provider} drew ${done?.nodes} nodes`);
    check(done.provider === provider, `${provider} reported as ${done.provider}`);
    log(`${provider}: ${done.nodes} nodes, ${done.edges} edges`);
  }

  // A retired model name reaches the person as the provider's own message, not as a network fault.
  const retired = await fetch(`${BASE}/rooms/provider-test/jobs`, {
    method: "POST",
    headers: { "x-collabboard-owner": OWNER, "content-type": "application/json" },
    body: JSON.stringify({ canvasId: "canvas-retired", prompt: "anything", provider: "openai", model: "retired-model" }),
  }).then((r) => r.json());
  const retiredJob = await readJob(retired.jobId);
  check(retiredJob.error, "a retired model fails");
  check(/does not exist/i.test(retiredJob.error), `the provider message comes through: ${retiredJob.error}`);
  check(!/network/i.test(retiredJob.error), "it is not collapsed into a network failure");
  log("retired model:", retiredJob.error);

  // The room document never holds a key.
  const state = await fetch(`${BASE}/rooms/provider-test/state`).then((r) => r.json());
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Buffer.from(state.update, "base64"));
  const everything = JSON.stringify({
    nodes: [...doc.getMap("diagramNodes").values()],
    edges: [...doc.getMap("diagramEdges").values()],
    jobs: [...doc.getMap("diagramJobs").values()],
  });
  for (const key of Object.values(KEYS)) check(!everything.includes(key), "no key in the room document");
  log("room document clean");

  // Neither do the logs.
  const logText = logs.join("");
  for (const key of Object.values(KEYS)) check(!logText.includes(key), "no key in the logs");
  check(/job done/.test(logText), "the logs record the job");
  log("logs clean");

  // The key file is encrypted, and the secret is 32 bytes.
  const stored = await readFile(path.join(dataDir, "provider-keys.json"), "utf8");
  for (const key of Object.values(KEYS)) check(!stored.includes(key), "the key file is encrypted");
  const secret = await readFile(path.join(dataDir, "provider-keys.secret"), "utf8");
  check(Buffer.from(secret.trim(), "base64").length === 32, "the secret is 32 bytes");
  log("keys encrypted at rest");

  // Removing a provider wipes it.
  await fetch(`${BASE}/providers/openai`, { headers: { "x-collabboard-owner": OWNER }, method: "DELETE" });
  const afterDelete = await fetch(`${BASE}/providers`, { headers: { "x-collabboard-owner": OWNER } }).then((r) => r.json());
  check(afterDelete.providers.find((p) => p.id === "openai").connected === false, "removing a key disconnects it");
  log("PASS: providers store keys safely and all four draw");
} catch (error) {
  exitCode = 1;
  console.error("[providers] FAIL:", error instanceof Error ? error.message : String(error));
} finally {
  for (const child of children) {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      // gone
    }
  }
}
process.exit(exitCode);
