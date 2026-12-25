// A real MCP client over HTTP, against the gateway and the room service.
import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as Y from "yjs";

const REPO = "/workspace/build/collabboard-v2";
const ROOM_PORT = 8137;
const GATEWAY_PORT = 8138;
const ROOM = "agent-room";
const TOKEN = "dev-token";
const log = (...args) => console.log("[gateway]", ...args);

const children = [];
const start = (name, command, args, options = {}) => {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], detached: true, ...options });
  child.stdout.on("data", (data) => process.stdout.write(`[${name}] ${data}`));
  child.stderr.on("data", (data) => {
    if (!/Debugger|DevTools|dbus/i.test(String(data))) process.stderr.write(`[${name}!] ${data}`);
  });
  children.push(child);
  return child;
};

async function waitFor(check, timeoutMs, label) {
  const started = Date.now();
  for (;;) {
    if (await check()) return;
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

let nextId = 1;
async function rpc(method, params, token = TOKEN) {
  const response = await fetch(`http://localhost:${GATEWAY_PORT}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      "x-room": ROOM,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
  });
  return { status: response.status, body: await response.json() };
}

function check(condition, message) {
  if (!condition) throw new Error(message);
}

let exitCode = 0;
const dataDir = await mkdtemp(path.join(tmpdir(), "collabboard-gateway-"));
try {
  start("room", "npx", ["tsx", "services/room/src/server.ts"], {
    cwd: REPO,
    env: { ...process.env, PORT: String(ROOM_PORT), DATA_DIR: dataDir, BOARD_URL: "http://localhost:8092" },
  });
  start("gateway", "npx", ["tsx", "services/gateway/src/server.ts"], {
    cwd: REPO,
    env: {
      ...process.env,
      PORT: String(GATEWAY_PORT),
      ROOM_URL: `ws://localhost:${ROOM_PORT}`,
      AGENT_TOKENS: "claude-code:dev-token,other-agent:other-token",
      STALE_AFTER_MS: "1000",
    },
  });

  await waitFor(async () => {
    try {
      return (await fetch(`http://localhost:${GATEWAY_PORT}/health`)).ok;
    } catch {
      return false;
    }
  }, 30000, "the gateway");
  log("services up");

  // A bad token is refused, and says why.
  const denied = await rpc("tools/list", {}, "wrong-token");
  check(denied.status === 401, `a bad token answered ${denied.status}`);
  check(/not a known agent/i.test(denied.body.error.message), "the refusal explains itself");

  // Initialize.
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "test-client", version: "0" } });
  check(init.body.result.serverInfo.name === "collabboard-board", "initialize names the server");
  check(init.body.result.capabilities.tools, "tools capability offered");
  log("initialize ok:", init.body.result.protocolVersion);

  const list = await rpc("tools/list", {});
  const names = list.body.result.tools.map((tool) => tool.name);
  for (const expected of ["claim_task", "log_commit", "attach", "note", "board_context"]) {
    check(names.includes(expected), `${expected} is offered`);
  }
  log("tools:", names.join(", "));

  const claim = await rpc("tools/call", { name: "claim_task", arguments: { taskId: "task-1", taskTitle: "Signup flow" } });
  check(!claim.body.result.isError, `claim failed: ${claim.body.result.content?.[0]?.text}`);
  log("claimed task-1");

  const attributed = await rpc("tools/call", {
    name: "log_commit",
    arguments: { sha: "aaa1111", message: "feat: signup form", taskId: "task-1", added: 42, removed: 7, branch: "main" },
  });
  check(JSON.parse(attributed.body.result.content[0].text).attributed === true, "a commit on a claimed task is attributed");

  const stray = await rpc("tools/call", {
    name: "log_commit",
    arguments: { sha: "bbb2222", message: "chore: tidy up", added: 3, removed: 12 },
  });
  check(JSON.parse(stray.body.result.content[0].text).attributed === false, "a commit with no claim is unattributed");
  log("commits: one attributed, one not");

  await rpc("tools/call", { name: "attach", arguments: { taskId: "task-1", name: "design", url: "https://example.com/design.png" } });
  await rpc("tools/call", { name: "note", arguments: { taskId: "task-1", text: "The form needs a review before merge." } });

  const context = await rpc("tools/call", { name: "board_context", arguments: {} });
  const parsed = JSON.parse(context.body.result.content[0].text);
  check(parsed.claims.length === 1, "one claim in the context");
  check(parsed.claims[0].commits === 1, "the claim counts its commit");
  check(parsed.unattributedCommits === 1, "one unattributed commit");
  log("board_context:", JSON.stringify({ claims: parsed.claims.length, unattributed: parsed.unattributedCommits }));

  // The resource serves the same context.
  const resource = await rpc("resources/read", { uri: `board://room/${ROOM}` });
  check(JSON.parse(resource.body.result.contents[0].text).claims.length === 1, "the resource serves the context");

  // A claim with no commit goes stale, and says so.
  await new Promise((resolve) => setTimeout(resolve, 1400));
  const stale = await rpc("tools/call", { name: "board_context", arguments: {} });
  const staleParsed = JSON.parse(stale.body.result.content[0].text);
  check(staleParsed.staleClaims.length === 0, "the claim that has a commit is not stale");
  const other = await rpc("tools/call", { name: "claim_task", arguments: { taskId: "task-2" } }, "other-token");
  check(!other.body.result.isError, "a second agent can claim");
  await new Promise((resolve) => setTimeout(resolve, 1400));
  const staleAgain = await rpc("tools/call", { name: "board_context", arguments: {} });
  const staleParsedAgain = JSON.parse(staleAgain.body.result.content[0].text);
  check(staleParsedAgain.staleClaims.length === 1, `one stale claim, got ${staleParsedAgain.staleClaims.length}`);
  log("stale claim flagged:", JSON.stringify(staleParsedAgain.staleClaims[0]));

  // The records are in the room document, where the app reads them.
  const state = await fetch(`http://localhost:${ROOM_PORT}/rooms/${ROOM}/state`).then((r) => r.json());
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Buffer.from(state.update, "base64"));
  check(doc.getMap("agentClaims").size === 2, "claims are in the room");
  check(doc.getMap("agentCommits").size === 2, "commits are in the room");
  check(doc.getMap("agentEvents").size === 2, "notes and attachments are in the room");
  log("PASS: the gateway writes agent activity into the room");
} catch (error) {
  exitCode = 1;
  console.error("[gateway] FAIL:", error instanceof Error ? error.message : String(error));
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
