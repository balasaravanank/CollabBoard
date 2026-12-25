/**
 * The agent gateway: a Model Context Protocol server over HTTP.
 *
 * Another person's coding agent attaches here with its own token, and every tool call becomes a
 * record in the room document: a claim on a task, a commit, a note, an attachment. The gateway
 * holds no state of its own; the room is the state.
 *
 *   POST /mcp?room=<roomId>   JSON-RPC 2.0 (initialize, tools/list, tools/call, resources/*)
 *   GET  /health              { ok, version, rooms, agents }
 *
 * Auth: Authorization: Bearer <token>, matched against AGENT_TOKENS ("name:token,name2:token2").
 */
import http from "node:http";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import WebSocket from "ws";

const PORT = Number(process.env.PORT ?? 8093);
const ROOM_URL = process.env.ROOM_URL ?? "ws://localhost:8091";
const SERVICE_TOKEN = process.env.SERVICE_TOKEN ?? "dev-service-token";
const VERSION = "0.1.0";

/** The gateway has no person's session, so it joins rooms with the service token. */
class ServiceSocket extends WebSocket {
  constructor(address: string | URL, protocols?: string | string[]) {
    super(address, protocols, { headers: { "x-collabboard-service-token": SERVICE_TOKEN } });
  }
}
/** A claim with no commit after this long is stale and is shown as such. */
const STALE_AFTER_MS = Number(process.env.STALE_AFTER_MS ?? 4 * 60 * 60 * 1000);

interface Agent {
  name: string;
  token: string;
}

const AGENTS: Agent[] = (process.env.AGENT_TOKENS ?? "claude-code:dev-token")
  .split(",")
  .map((entry) => entry.trim())
  .filter(Boolean)
  .map((entry) => {
    const [name, token] = entry.split(":");
    return { name: name || "agent", token: token || "" };
  });

interface RoomLink {
  room: string;
  doc: Y.Doc;
  provider: WebsocketProvider;
  ready: Promise<void>;
}

const rooms = new Map<string, RoomLink>();

function log(level: "info" | "warn" | "error", message: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ at: new Date().toISOString(), level, message, ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

/** One document per room, kept warm, joined over the room service's websocket. */
function roomDoc(room: string): RoomLink {
  const existing = rooms.get(room);
  if (existing) return existing;
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(ROOM_URL, `/sync/${room}`, doc, {
    WebSocketPolyfill: ServiceSocket as unknown as typeof globalThis.WebSocket,
    connect: true,
  });
  const ready = new Promise<void>((resolve) => {
    const timer = setTimeout(() => resolve(), 8000);
    provider.on("sync", () => {
      clearTimeout(timer);
      resolve();
    });
  });
  const link: RoomLink = { room, doc, provider, ready };
  rooms.set(room, link);
  log("info", "joined room", { room });
  return link;
}

interface Claim {
  id: string;
  agent: string;
  taskId: string;
  taskTitle?: string;
  at: number;
}

interface Commit {
  id: string;
  agent: string;
  sha: string;
  message: string;
  branch?: string;
  taskId?: string;
  added: number;
  removed: number;
  at: number;
  attributed: boolean;
}

interface AgentEvent {
  id: string;
  agent: string;
  kind: "note" | "attach";
  taskId?: string;
  text: string;
  at: number;
}

function maps(doc: Y.Doc) {
  return {
    claims: doc.getMap<Claim>("agentClaims"),
    commits: doc.getMap<Commit>("agentCommits"),
    events: doc.getMap<AgentEvent>("agentEvents"),
    tasks: doc.getMap<Record<string, unknown>>("tasks"),
    canvases: doc.getMap<Record<string, unknown>>("canvases"),
    nodes: doc.getMap<Record<string, unknown>>("diagramNodes"),
  };
}

/** Which claims are stale: taken, and nothing committed against them. */
function staleClaims(claims: Claim[], commits: Commit[], now = Date.now()): Claim[] {
  return claims.filter((claim) => {
    const used = commits.some((commit) => commit.taskId === claim.taskId && commit.agent === claim.agent);
    return !used && now - claim.at > STALE_AFTER_MS;
  });
}

function boardContext(doc: Y.Doc): Record<string, unknown> {
  const store = maps(doc);
  const claims = [...store.claims.values()];
  const commits = [...store.commits.values()];
  const tasks = [...store.tasks.values()];
  const canvases = [...store.canvases.values()];
  const nodes = [...store.nodes.values()];
  const now = Date.now();

  return {
    canvases: canvases.map((canvas) => ({
      id: canvas.id,
      name: canvas.name,
      group: canvas.group,
      nodes: nodes.filter((node) => node.diagramId === canvas.id).length,
    })),
    tasks: tasks.map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      owner: task.owner,
      claimedBy: claims.find((claim) => claim.taskId === task.id)?.agent ?? null,
    })),
    claims: claims.map((claim) => {
      const mine = commits.filter((commit) => commit.taskId === claim.taskId && commit.agent === claim.agent && commit.attributed);
      return {
        taskId: claim.taskId,
        agent: claim.agent,
        at: claim.at,
        commits: mine.length,
        added: mine.reduce((total, commit) => total + commit.added, 0),
        removed: mine.reduce((total, commit) => total + commit.removed, 0),
      };
    }),
    unattributedCommits: commits.filter((commit) => !commit.attributed).length,
    staleClaims: staleClaims(claims, commits, now).map((claim) => ({ taskId: claim.taskId, agent: claim.agent, since: claim.at })),
    recentCommits: commits
      .sort((a, b) => b.at - a.at)
      .slice(0, 10)
      .map((commit) => ({
        sha: commit.sha.slice(0, 7),
        agent: commit.agent,
        message: commit.message,
        ...(commit.taskId ? { taskId: commit.taskId } : {}),
        added: commit.added,
        removed: commit.removed,
        attributed: commit.attributed,
      })),
  };
}

const TOOLS = [
  {
    name: "claim_task",
    description: "Take a task on the board before working on it. A claim with no commits shows up as stale.",
    inputSchema: {
      type: "object",
      properties: { taskId: { type: "string" }, taskTitle: { type: "string" } },
      required: ["taskId"],
    },
  },
  {
    name: "log_commit",
    description: "Record a commit against the task you claimed. Without a claimed task it lands in the unattributed column.",
    inputSchema: {
      type: "object",
      properties: {
        sha: { type: "string" },
        message: { type: "string" },
        branch: { type: "string" },
        taskId: { type: "string" },
        added: { type: "number" },
        removed: { type: "number" },
      },
      required: ["sha", "message"],
    },
  },
  {
    name: "attach",
    description: "Attach a link or file reference to a task.",
    inputSchema: {
      type: "object",
      properties: { taskId: { type: "string" }, name: { type: "string" }, url: { type: "string" } },
      required: ["taskId", "name", "url"],
    },
  },
  {
    name: "note",
    description: "Leave a line of context on a task.",
    inputSchema: {
      type: "object",
      properties: { taskId: { type: "string" }, text: { type: "string" } },
      required: ["taskId", "text"],
    },
  },
  {
    name: "board_context",
    description: "What is on the board: canvases, tasks, claims, unattributed commits and stale claims.",
    inputSchema: { type: "object", properties: {} },
  },
];

interface RpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

function ok(id: RpcRequest["id"], result: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result };
}

function fail(id: RpcRequest["id"], code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function callTool(name: string, args: Record<string, unknown>, agent: string, doc: Y.Doc): unknown {
  const store = maps(doc);
  const now = Date.now();

  if (name === "claim_task") {
    const taskId = String(args.taskId ?? "");
    if (!taskId) throw new Error("taskId is required");
    const id = `${agent}:${taskId}`;
    const claim: Claim = {
      id,
      agent,
      taskId,
      ...(args.taskTitle ? { taskTitle: String(args.taskTitle) } : {}),
      at: now,
    };
    store.claims.set(id, claim);
    log("info", "claim", { agent, taskId });
    return { claimed: claim };
  }

  if (name === "log_commit") {
    const sha = String(args.sha ?? "");
    const message = String(args.message ?? "");
    if (!sha || !message) throw new Error("sha and message are required");
    const taskId = args.taskId ? String(args.taskId) : undefined;
    // A commit counts as attributed only when it names a task this agent actually holds. Guessing
    // from "this agent has some claim" would put work nobody claimed into a claimed column, which is
    // the one direction that misleads the board.
    const claimedByAgent = taskId ? store.claims.get(`${agent}:${taskId}`) !== undefined : false;
    const commit: Commit = {
      id: sha,
      agent,
      sha,
      message,
      ...(args.branch ? { branch: String(args.branch) } : {}),
      ...(taskId ? { taskId } : {}),
      added: Number(args.added ?? 0),
      removed: Number(args.removed ?? 0),
      at: now,
      attributed: claimedByAgent,
    };
    store.commits.set(sha, commit);
    log("info", "commit", { agent, sha: sha.slice(0, 7), attributed: commit.attributed });
    return { commit, attributed: commit.attributed };
  }

  if (name === "attach" || name === "note") {
    const taskId = args.taskId ? String(args.taskId) : undefined;
    const text = name === "attach" ? `${String(args.name ?? "file")} ${String(args.url ?? "")}`.trim() : String(args.text ?? "");
    if (!text) throw new Error("nothing to record");
    const event: AgentEvent = {
      id: `${agent}-${now}-${Math.random().toString(36).slice(2, 7)}`,
      agent,
      kind: name,
      ...(taskId ? { taskId } : {}),
      text,
      at: now,
    };
    store.events.set(event.id, event);
    return { recorded: event };
  }

  if (name === "board_context") {
    return boardContext(doc);
  }

  throw new Error(`unknown tool: ${name}`);
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization, content-type, x-room",
    "access-control-allow-methods": "GET, POST, OPTIONS",
  };

  if (req.method === "OPTIONS") {
    res.writeHead(204, cors).end();
    return;
  }

  if (url.pathname === "/health") {
    res.writeHead(200, { ...cors, "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, version: VERSION, rooms: rooms.size, agents: AGENTS.map((agent) => agent.name) }));
    return;
  }

  if (url.pathname !== "/mcp") {
    res.writeHead(404, { ...cors, "content-type": "application/json" }).end(JSON.stringify({ error: "not found" }));
    return;
  }

  const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "").trim();
  const agent = AGENTS.find((entry) => entry.token && entry.token === token);
  if (!agent) {
    res.writeHead(401, { ...cors, "content-type": "application/json" }).end(
      JSON.stringify(fail(null, -32001, "That token is not a known agent. Ask for a token for this room.")),
    );
    log("warn", "rejected token", { path: url.pathname });
    return;
  }

  const room = (req.headers["x-room"] as string | undefined) ?? url.searchParams.get("room") ?? "";
  if (!room) {
    res.writeHead(400, { ...cors, "content-type": "application/json" }).end(
      JSON.stringify(fail(null, -32602, "Name the canvas: add ?room=<canvas id> to the URL. The id is the last part of the canvas address.")),
    );
    return;
  }
  const link = roomDoc(room);
  await link.ready;
  if (!link.provider.synced) {
    // Writing into a document that never synced would report success and lose the work.
    res.writeHead(503, { ...cors, "content-type": "application/json" }).end(JSON.stringify(fail(null, -32002, "The room service is not reachable. Try again shortly.")));
    return;
  }

  const raw = await readBody(req);
  let request: RpcRequest;
  try {
    request = JSON.parse(raw) as RpcRequest;
  } catch {
    res.writeHead(400, { ...cors, "content-type": "application/json" }).end(JSON.stringify(fail(null, -32700, "That body is not JSON.")));
    return;
  }

  let response: unknown;
  try {
    switch (request.method) {
      case "initialize":
        response = ok(request.id, {
          protocolVersion: "2025-06-18",
          serverInfo: { name: "collabboard-board", version: VERSION },
          capabilities: { tools: {}, resources: {} },
          instructions: "Claim a task before you work, log each commit, and read board_context before you start.",
        });
        break;
      case "notifications/initialized":
        response = ok(request.id, {});
        break;
      case "ping":
        response = ok(request.id, {});
        break;
      case "tools/list":
        response = ok(request.id, { tools: TOOLS });
        break;
      case "tools/call": {
        const params = request.params ?? {};
        const name = String(params.name ?? "");
        const args = (params.arguments ?? {}) as Record<string, unknown>;
        try {
          const result = callTool(name, args, agent.name, link.doc);
          response = ok(request.id, {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          });
        } catch (error) {
          response = ok(request.id, {
            content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
            isError: true,
          });
        }
        break;
      }
      case "resources/list":
        response = ok(request.id, {
          resources: [{ uri: `board://room/${room}`, name: "Board context", mimeType: "application/json" }],
        });
        break;
      case "resources/read": {
        const params = request.params ?? {};
        const uri = String(params.uri ?? "");
        if (!uri.startsWith("board://")) {
          response = fail(request.id, -32602, "Only board:// resources are served here.");
          break;
        }
        response = ok(request.id, {
          contents: [{ uri, mimeType: "application/json", text: JSON.stringify(boardContext(link.doc), null, 2) }],
        });
        break;
      }
      default:
        response = fail(request.id, -32601, `No such method: ${request.method}`);
    }
  } catch (error) {
    response = fail(request.id, -32603, error instanceof Error ? error.message : "The gateway failed.");
    log("error", "request failed", { method: request.method, error: String(error) });
  }

  res.writeHead(200, { ...cors, "content-type": "application/json" });
  res.end(JSON.stringify(response));
});

process.on("unhandledRejection", (reason) => log("error", "unhandled rejection", { error: String(reason) }));
process.on("uncaughtException", (error) => log("error", "uncaught exception", { error: error.message }));

server.listen(PORT, () => {
  log("info", "gateway up", { port: PORT, room: ROOM_URL, agents: AGENTS.map((agent) => agent.name) });
});
