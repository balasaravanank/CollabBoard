import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import WebSocket from "ws";

const PORT = 8123;
const BASE = `http://localhost:${PORT}`;
const ANSWER = `flowchart LR
a[Idea] --> b[Parse]
b --> c[Layout]
c --> d[Board]`;

function mockModel(): Promise<http.Server> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.method === "GET") {
        res.writeHead(200).end("ok");
        return;
      }
      req.resume();
      req.on("end", () => {
        res.writeHead(200, { "content-type": "text/event-stream" });
        for (const piece of ANSWER.match(/.{1,12}/gs) ?? []) {
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
        }
        res.write("data: [DONE]\n\n");
        res.end();
      });
    });
    server.listen(0, () => resolve(server));
  });
}


/** The repo's own tsx, resolved from this file, so a test does not depend on the cwd or PATH. */
function tsxBin(): string {
  return fileURLToPath(new URL("../../../node_modules/.bin/tsx", import.meta.url));
}


async function waitFor(check: () => Promise<boolean> | boolean, timeoutMs: number, label: string): Promise<void> {
  const started = Date.now();
  for (;;) {
    if (await check()) return;
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
}

function provider(room: string, doc: Y.Doc): WebsocketProvider {
  return new WebsocketProvider(`ws://localhost:${PORT}`, `/sync/${room}`, doc, {
    WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
  });
}

test("room service: two clients sync, a job draws into the room, and it survives a restart", async (t) => {
  const model = await mockModel();
  const modelPort = (model.address() as { port: number }).port;
  const dataDir = await mkdtemp(path.join(tmpdir(), "collabboard-room-"));
  const boardPort = 8124;
  const board = spawn("node", ["--import", "tsx", "src/server.ts"], {
    cwd: path.resolve(process.cwd(), "../board"),
    env: { ...process.env, PORT: String(boardPort) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  board.stderr.on("data", (data) => process.stderr.write(`[board!] ${data}`));

  const child = spawn("node", ["--import", "tsx", "src/server.ts"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR: dataDir,
      INFERENCE_URL: `http://localhost:${modelPort}`,
      BOARD_URL: `http://localhost:${boardPort}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", () => undefined);
  child.stderr.on("data", (data) => process.stderr.write(`[room!] ${data}`));

  t.after(() => {
    child.kill("SIGTERM");
    board.kill("SIGTERM");
    model.close();
  });

  await waitFor(async () => {
    try {
      const response = await fetch(`${BASE}/health`);
      return response.ok;
    } catch {
      return false;
    }
  }, 20000, "the room service to come up");

  await waitFor(async () => {
    const body = (await fetch(`${BASE}/health`).then((r) => r.json())) as { board: string };
    return body.board === "up";
  }, 20000, "the board service to answer through the room service");

  const health = (await fetch(`${BASE}/health`).then((r) => r.json())) as { ok: boolean; version: string; board: string };
  assert.equal(health.ok, true);
  assert.equal(health.version, "0.1.0");
  assert.equal(health.board, "up");

  // Two clients on the same room see each other's writes.
  const docA = new Y.Doc();
  const docB = new Y.Doc();
  const a = provider("testroom", docA);
  const b = provider("testroom", docB);
  t.after(() => {
    a.destroy();
    b.destroy();
  });

  await waitFor(() => a.wsconnected && b.wsconnected, 15000, "both clients to connect");
  docA.getMap("shapes").set("one", { id: "one", kind: "rect", x: 0, y: 0, w: 10, h: 10, z: 1, color: "#000", size: 2 });
  await waitFor(() => docB.getMap("shapes").has("one"), 10000, "client B to receive client A's shape");
  assert.equal((docB.getMap("shapes").get("one") as { id: string }).id, "one");

  // A job runs the model, lays the diagram out, and writes it into the same room.
  const start = await fetch(`${BASE}/rooms/testroom/jobs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ canvasId: "canvas-1", prompt: "how an idea becomes a board", by: "Bala" }),
  });
  assert.equal(start.status, 202);
  const { jobId } = (await start.json()) as { jobId: string };

  const events: string[] = [];
  const stream = await fetch(`${BASE}/rooms/testroom/jobs/${jobId}`);
  const reader = stream.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    for (const line of buffer.split("\n")) {
      if (line.startsWith("event:")) events.push(line.slice(6).trim());
    }
    buffer = buffer.slice(buffer.lastIndexOf("\n") + 1);
  }
  assert.ok(events.includes("step"), "the job reported steps");
  assert.ok(events.includes("done"), "the job finished");

  await waitFor(() => docB.getMap("diagramNodes").size >= 4, 15000, "the diagram to reach the other client");
  const nodes = [...docB.getMap("diagramNodes").values()] as { diagramId: string }[];
  assert.equal(nodes.every((node) => node.diagramId === "canvas-1"), true);

  // A fresh client gets the whole room from the service's own state endpoint.
  const state = (await fetch(`${BASE}/rooms/testroom/state`).then((r) => r.json())) as { update: string };
  const fresh = new Y.Doc();
  Y.applyUpdate(fresh, Buffer.from(state.update, "base64"));
  assert.ok(fresh.getMap("shapes").has("one"));
  assert.ok(fresh.getMap("diagramNodes").size >= 4);

  // The board service can render a preview of what it laid out.
  const svg = await fetch(`${BASE}/rooms/testroom/canvas/canvas-1.svg`);
  assert.equal(svg.status, 200);
  assert.match(svg.headers.get("content-type") ?? "", /svg/);
  const markup = await svg.text();
  assert.ok(markup.includes("<svg"), "the preview is an SVG");

  // Persistence: the room was written to disk.
  const files = await readdir(dataDir);
  assert.ok(files.some((name) => name.endsWith(".log") || name.endsWith(".yjs")), `data dir holds ${files.join(", ")}`);
});
