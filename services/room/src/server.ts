/**
 * The room service.
 *
 * It owns the shared Yjs document for every room, keeps it on disk, and runs diagram jobs one at
 * a time. The board stays up when the workstation is off; only the diagram job needs the model.
 *
 *   wss  /sync/:roomId      the Yjs sync protocol (binary updates and awareness)
 *   GET  /health            { ok, version, rooms, jobs }
 *   GET  /rooms/:id/state   { update } one base64 snapshot, to open a room fast
 *   POST /rooms/:id/jobs    { canvasId, prompt, by, maxTokens } -> { jobId }
 *   GET  /rooms/:id/jobs/:jobId   server-sent events: step, delta, done, error
 */
import http from "node:http";
import { mkdir, readFile, writeFile, appendFile, rename } from "node:fs/promises";
import path from "node:path";
import { WebSocketServer, WebSocket } from "ws";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { applyDiagram, extractMermaid } from "../../../packages/diagram/src/index.ts";
import {
  PROVIDERS,
  ProviderError,
  deleteProviderKey,
  listProviders,
  providerLabel,
  setProviderKey,
  streamFromProvider,
  testProvider,
  type ProviderId,
} from "./providers.ts";

const PORT = Number(process.env.PORT ?? 8091);
const DATA_DIR = process.env.DATA_DIR ?? path.join(process.cwd(), "data");
const INFERENCE_URL = process.env.INFERENCE_URL ?? "http://localhost:8080";
const BOARD_URL = process.env.BOARD_URL ?? "http://localhost:8092";
const GATEWAY_URL = process.env.GATEWAY_URL ?? "";
const AUTH_URL = process.env.AUTH_URL ?? "";
const SERVICE_TOKEN = process.env.SERVICE_TOKEN ?? "dev-service-token";
// A deployment that has not been given an auth service still starts, but says so instead of pretending
// a socket was checked. Production sets AUTH_REQUIRED=1 and AUTH_URL, and the doctor checks both.
const AUTH_REQUIRED = process.env.AUTH_REQUIRED === "1";
const GATEWAY_TOKEN = process.env.GATEWAY_TOKEN ?? "";
// Speech to text is its own model, reached over an OpenAI-compatible transcription endpoint
// (faster-whisper-server, whisper.cpp's server, or anything that speaks /v1/audio/transcriptions).
// The app never records to a browser API and never sees the model.
const WHISPER_URL = process.env.WHISPER_URL ?? "";
const WHISPER_MODEL = process.env.WHISPER_MODEL ?? "small";
const WHISPER_LANGUAGE = process.env.WHISPER_LANGUAGE ?? "";
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const RENDER_INTERVAL_MS = 90;
const COMPACT_EVERY_MS = 60_000;
const VERSION = "0.1.0";

let boardCheckedAt = 0;
let boardUp = false;

/** Health means something: is the board service actually answering? Cached for a few seconds. */
async function boardReachable(): Promise<boolean> {
  if (Date.now() - boardCheckedAt < 5000) return boardUp;
  boardCheckedAt = Date.now();
  try {
    const response = await fetch(`${BOARD_URL}/health`, { signal: AbortSignal.timeout(1500) });
    boardUp = response.ok;
  } catch {
    boardUp = false;
  }
  return boardUp;
}

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;
const PING_INTERVAL_MS = 25_000;

interface Room {
  name: string;
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  sockets: Set<WebSocket>;
  /** Updates not yet written to the log. */
  pending: Uint8Array[];
  saving: boolean;
  /** Something changed since the last snapshot. */
  dirty: boolean;
  usedAt: number;
}

const rooms = new Map<string, Room>();
const loading = new Map<string, Promise<Room>>();

function roomPath(name: string, suffix: string): string {
  const safe = name.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80) || "room";
  return path.join(DATA_DIR, `${safe}.${suffix}`);
}

async function readIfPresent(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** One load per room: a second socket handed a half-read room would sync it as empty. */
function loadRoom(name: string): Promise<Room> {
  const existing = rooms.get(name);
  if (existing) {
    existing.usedAt = Date.now();
    return Promise.resolve(existing);
  }
  let load = loading.get(name);
  if (!load) {
    load = readRoom(name).finally(() => loading.delete(name));
    loading.set(name, load);
  }
  return load;
}

async function readRoom(name: string): Promise<Room> {
  const doc = new Y.Doc();
  const room: Room = {
    name,
    doc,
    awareness: new awarenessProtocol.Awareness(doc),
    sockets: new Set(),
    pending: [],
    saving: false,
    dirty: false,
    usedAt: Date.now(),
  };
  room.awareness.setLocalState(null);

  // A snapshot that exists but cannot be read must refuse the room: opening it empty would let the next
  // compaction overwrite the real one.
  const snapshot = await readIfPresent(roomPath(name, "yjs"));
  if (snapshot) Y.applyUpdate(doc, new Uint8Array(snapshot));
  const saved = await readIfPresent(roomPath(name, "log"));
  for (const line of (saved?.toString("utf8") ?? "").split("\n")) {
    if (!line.trim()) continue;
    room.dirty = true;
    try {
      Y.applyUpdate(doc, Buffer.from(line, "base64"));
    } catch (error) {
      // A crash mid-append leaves one torn line; the lines around it are still good.
      log("error", "skipped an unreadable log line", { room: name, error: String(error) });
    }
  }
  rooms.set(name, room);

  doc.on("update", (update: Uint8Array, origin: unknown) => {
    room.pending.push(update);
    room.dirty = true;
    const message = encodeSyncUpdate(update);
    for (const socket of room.sockets) {
      if (socket !== origin && socket.readyState === WebSocket.OPEN) socket.send(message);
    }
    void persist(room);
  });

  room.awareness.on("update", ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
    const changed = added.concat(updated, removed);
    const message = encodeAwareness(room.awareness, changed);
    for (const socket of room.sockets) {
      if (socket !== origin && socket.readyState === WebSocket.OPEN) socket.send(message);
    }
  });

  return room;
}

function encodeSyncUpdate(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_SYNC);
  syncProtocol.writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

function encodeAwareness(awareness: awarenessProtocol.Awareness, clients: number[]): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_AWARENESS);
  encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(awareness, clients));
  return encoding.toUint8Array(encoder);
}

/** Append the pending updates, and fold the log into the snapshot now and then. */
async function persist(room: Room): Promise<void> {
  if (room.saving || room.pending.length === 0) return;
  room.saving = true;
  const batch = room.pending.splice(0, room.pending.length);
  try {
    await mkdir(DATA_DIR, { recursive: true });
    const lines = batch.map((update) => Buffer.from(update).toString("base64")).join("\n");
    await appendFile(roomPath(room.name, "log"), `${lines}\n`);
  } catch (error) {
    room.pending.unshift(...batch);
    throw error;
  } finally {
    room.saving = false;
  }
  // Whatever arrived while that write was in flight.
  void persist(room);
}

async function compact(room: Room): Promise<void> {
  while (room.saving) await new Promise((resolve) => setTimeout(resolve, 10));
  if (!room.dirty) return;
  // Holding `saving` keeps new updates in memory until the log has been emptied, so none are emptied with it.
  room.saving = true;
  room.dirty = false;
  const folded = room.pending.length;
  try {
    const snapshot = Y.encodeStateAsUpdate(room.doc);
    await mkdir(DATA_DIR, { recursive: true });
    const target = roomPath(room.name, "yjs");
    const temp = `${target}.tmp`;
    await writeFile(temp, Buffer.from(snapshot));
    await rename(temp, target);
    await writeFile(roomPath(room.name, "log"), "");
    room.pending.splice(0, folded);
  } catch (error) {
    room.dirty = true;
    throw error;
  } finally {
    room.saving = false;
  }
  void persist(room);
}

/** Snapshot a room, and let go of it when nobody is in it, so memory follows use rather than history. */
async function tidy(room: Room): Promise<void> {
  await compact(room);
  const working = [...jobs.values()].some((job) => job.room === room.name && (job.status === "queued" || job.status === "running"));
  if (working || room.dirty || room.saving || room.sockets.size > 0 || Date.now() - room.usedAt < COMPACT_EVERY_MS) return;
  rooms.delete(room.name);
  queues.delete(room.name);
  room.awareness.destroy();
  room.doc.destroy();
}

// ---------------------------------------------------------------------------
// Diagram jobs: one at a time per room, streamed to whoever is watching.
// ---------------------------------------------------------------------------

interface Job {
  id: string;
  room: string;
  owner: string;
  canvasId: string;
  prompt: string;
  by?: string;
  maxTokens?: number;
  provider: ProviderId;
  model: string;
  status: "queued" | "running" | "done" | "failed";
  error?: string;
  nodes: number;
  edges: number;
  createdAt: number;
  listeners: Set<http.ServerResponse>;
}

const jobs = new Map<string, Job>();
const queues = new Map<string, Promise<void>>();

/** Board ids repeat across rooms (every canvas starts with "c-board"), so a preview is filed under both. */
function previewKey(room: string, canvasId: string): string {
  return `${room}:${canvasId}`;
}

function emit(job: Job, event: string, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const listener of job.listeners) listener.write(payload);
}

function enqueue(roomName: string, job: Job): void {
  const previous = queues.get(roomName) ?? Promise.resolve();
  const next = previous.then(() => runJob(job)).catch(() => undefined);
  queues.set(roomName, next);
}

async function runJob(job: Job): Promise<void> {
  const room = await loadRoom(job.room);
  job.status = "running";
  log("info", "job started", { job: job.id, room: job.room, canvas: job.canvasId, provider: job.provider, model: job.model });

  let buffer = "";
  let inPass = false;
  let lastPass = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let announced = false;
  let failure: string | null = null;

  const pass = async (final: boolean): Promise<void> => {
    if (inPass) return;
    inPass = true;
    lastPass = Date.now();
    try {
      const extracted = extractMermaid(buffer, final);
      if (!extracted.source) return;
      const response = await fetch(`${BOARD_URL}/render`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ canvasId: previewKey(job.room, job.canvasId), mermaid: extracted.source, final }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        if (final) throw new Error(`the board service answered ${response.status} ${detail.slice(0, 160)}`);
        return;
      }
      const diagram = (await response.json()) as Parameters<typeof applyDiagram>[2];
      applyDiagram(room.doc, job.canvasId, diagram, { final, origin: "room-service" });
      job.nodes = diagram.nodes.length;
      job.edges = diagram.edges.length;
      if (!announced && job.nodes > 0) {
        announced = true;
        emit(job, "step", { label: "Laid it out", detail: `${job.nodes} nodes, ${job.edges} edges` });
      }
    } finally {
      inPass = false;
    }
  };

  const schedulePass = (final: boolean): void => {
    if (final) {
      if (timer) clearTimeout(timer);
      timer = null;
      return;
    }
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      void pass(false).catch((error) => log("warn", "render pass failed", { job: job.id, error: String(error) }));
    }, Math.max(0, RENDER_INTERVAL_MS - (Date.now() - lastPass)));
  };

  try {
    for await (const chunk of streamFromProvider({
      owner: job.owner,
      provider: job.provider,
      model: job.model,
      prompt: job.prompt,
      maxTokens: job.maxTokens ?? 320,
    })) {
      buffer += chunk;
      emit(job, "delta", { text: chunk });
      schedulePass(false);
    }
    if (timer) clearTimeout(timer);
    timer = null;
    // A scheduled pass may still be in flight; let it finish so the final one sees the whole stream.
    while (inPass) await new Promise((resolve) => setTimeout(resolve, 10));
    await pass(true);
    // Count what is actually in the room rather than trusting a pass that may have raced.
    let nodes = 0;
    let edges = 0;
    room.doc.getMap<{ diagramId: string }>("diagramNodes").forEach((record) => {
      if (record.diagramId === job.canvasId) nodes += 1;
    });
    room.doc.getMap<{ diagramId: string }>("diagramEdges").forEach((record) => {
      if (record.diagramId === job.canvasId) edges += 1;
    });
    job.nodes = nodes;
    job.edges = edges;
    job.status = "done";
    emit(job, "done", { nodes, edges, provider: job.provider, model: job.model });
    log("info", "job done", { job: job.id, nodes: job.nodes, edges: job.edges });
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
    job.status = "failed";
    job.error = failure;
    emit(job, "error", { message: failure });
    log("error", "job failed", { job: job.id, error: failure });
  } finally {
    for (const listener of job.listeners) listener.end();
    job.listeners.clear();
  }
}

/** One line per event, in a shape that reads at 1 AM: time, level, message, fields. */
function log(level: "info" | "warn" | "error", message: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ at: new Date().toISOString(), level, message, ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

// ---------------------------------------------------------------------------
// HTTP + websocket
// ---------------------------------------------------------------------------

/**
 * Whose provider keys this request may use. With accounts on it is the signed-in person, from their
 * session; the header is only believed in a development setup that has no auth service.
 */
async function ownerOf(req: http.IncomingMessage): Promise<string | null> {
  if (AUTH_REQUIRED) {
    try {
      const response = await fetch(`${AUTH_URL.replace(/\/+$/, "")}/api/auth/me`, {
        headers: { cookie: req.headers.cookie ?? "" },
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) return null;
      return ((await response.json()) as { user: { id: string } }).user.id;
    } catch {
      return null;
    }
  }
  const raw = req.headers["x-collabboard-owner"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return null;
  const clean = value.trim();
  return /^[A-Za-z0-9_-]{8,64}$/.test(clean) ? clean : null;
}


/**
 * Whether this request may touch this canvas.
 *
 * The room service does not verify a password and never sees one: it forwards the session cookie to the
 * auth service with its own service token and takes the answer. A canvas the caller is not a member of
 * is refused here, so an unauthenticated socket cannot open a room by guessing its id.
 */
async function authorizeCanvas(request: http.IncomingMessage, canvasId: string): Promise<{ ok: boolean; reason?: string }> {
  if (!AUTH_REQUIRED) return { ok: true };
  // The agent gateway is one of ours and has no person's session.
  if (request.headers["x-collabboard-service-token"] === SERVICE_TOKEN) return { ok: true };
  if (!AUTH_URL) return { ok: false, reason: "no auth service configured" };
  try {
    const response = await fetch(`${AUTH_URL.replace(/\/+$/, "")}/api/session/check?canvas=${encodeURIComponent(canvasId)}`, {
      headers: {
        cookie: request.headers.cookie ?? "",
        "x-collabboard-service-token": SERVICE_TOKEN,
      },
      signal: AbortSignal.timeout(4000),
    });
    if (response.ok) return { ok: true };
    const body = (await response.json().catch(() => ({}))) as { code?: string; error?: string };
    return { ok: false, reason: body.code ?? body.error ?? `status ${response.status}` };
  } catch (error) {
    return { ok: false, reason: `auth unreachable: ${String(error)}` };
  }
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*" });
  res.end(JSON.stringify(body));
}

/** A cap on request bodies. This service is reachable from the internet through the tunnel. */
const BODY_LIMIT_BYTES = Number(process.env.BODY_LIMIT_KB ?? 256) * 1024;

/**
 * Read a JSON body, or answer the request ourselves and return null. A body that is too large or not
 * JSON gets a plain sentence and a status code, never a stack trace and never a hung connection.
 */
async function readBody(req: http.IncomingMessage, res: http.ServerResponse): Promise<unknown | null> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    total += buffer.length;
    if (total > BODY_LIMIT_BYTES) {
      json(res, 413, { error: "body_too_large", message: `That request is larger than ${Math.round(BODY_LIMIT_BYTES / 1024)} KB.` });
      req.destroy();
      return null;
    }
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    json(res, 400, { error: "bad_json", message: "That request was not valid JSON." });
    return null;
  }
}

/**
 * A simple limit on diagram jobs, per person and per address, so one browser cannot spin the model in
 * a loop and take the box with it. Jobs are the only expensive thing this service runs.
 */
const JOB_RATE_PER_MINUTE = Number(process.env.JOB_RATE_PER_MINUTE ?? 6);
const jobStarts = new Map<string, number[]>();

function jobRateOk(key: string): boolean {
  const now = Date.now();
  const recent = (jobStarts.get(key) ?? []).filter((at) => now - at < 60_000);
  if (recent.length >= JOB_RATE_PER_MINUTE) {
    jobStarts.set(key, recent);
    return false;
  }
  recent.push(now);
  jobStarts.set(key, recent);
  return true;
}

function clientKey(req: http.IncomingMessage, owner: string | null): string {
  const forwarded = req.headers["x-forwarded-for"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const address = (raw ? String(raw).split(",")[0].trim() : "") || req.socket.remoteAddress || "unknown";
  return `${owner ?? "anon"}|${address}`;
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const parts = url.pathname.split("/").filter(Boolean);

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type, x-collabboard-owner",
      "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
    });
    res.end();
    return;
  }

  if (url.pathname === "/health") {
    const boardOk = await boardReachable();
    json(res, 200, {
      ok: boardOk,
      version: VERSION,
      rooms: rooms.size,
      jobs: jobs.size,
      running: [...jobs.values()].filter((job) => job.status === "running").length,
      queued: [...jobs.values()].filter((job) => job.status === "queued").length,
      board: boardOk ? "up" : "unreachable",
      gateway: GATEWAY_URL ? "configured" : "not configured",
      speech: WHISPER_URL ? `configured (${WHISPER_MODEL})` : "not configured",
    });
    return;
  }

  // Every room route is a workspace member's work, so it is checked before it is routed.
  if (parts[0] === "rooms" && parts[1]) {
    const allowed = await authorizeCanvas(req, parts[1]);
    if (!allowed.ok) {
      json(res, allowed.reason === "not-a-member" ? 403 : 401, { error: "You are not a member of this canvas's workspace.", code: allowed.reason ?? "unauthorized" });
      return;
    }
  }

  // Speech to text. The browser posts the recording; this service forwards it to the speech model and
  // returns the sentence. With no model configured it says so instead of pretending to listen.
  if (req.method === "POST" && parts[0] === "transcribe") {
    const canvas = url.searchParams.get("canvas") ?? "";
    const allowed = canvas ? await authorizeCanvas(req, canvas) : { ok: false, reason: "missing-canvas" };
    if (!allowed.ok) {
      json(res, allowed.reason === "missing-canvas" ? 400 : 401, { error: "You are not a member of this canvas's workspace.", code: allowed.reason ?? "unauthorized" });
      return;
    }
    if (!WHISPER_URL) {
      json(res, 501, { error: "No speech-to-text model is configured. Set WHISPER_URL to a Whisper-compatible server, then restart the room service.", code: "stt-not-configured" });
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > MAX_AUDIO_BYTES) {
        json(res, 413, { error: "That recording is longer than 25 MB.", code: "stt-too-large" });
        return;
      }
      chunks.push(chunk as Buffer);
    }
    if (size === 0) {
      json(res, 400, { error: "The recording was empty.", code: "stt-empty" });
      return;
    }
    const form = new FormData();
    form.append("file", new Blob([Buffer.concat(chunks)], { type: typeof req.headers["content-type"] === "string" ? req.headers["content-type"] : "audio/webm" }), "speech.webm");
    form.append("model", WHISPER_MODEL);
    form.append("response_format", "json");
    if (WHISPER_LANGUAGE) form.append("language", WHISPER_LANGUAGE);
    try {
      const upstream = await fetch(`${WHISPER_URL.replace(/\/+$/, "")}/v1/audio/transcriptions`, { method: "POST", body: form, signal: AbortSignal.timeout(120_000) });
      const text = await upstream.text();
      if (!upstream.ok) {
        json(res, 502, { error: `The speech service answered ${upstream.status}: ${text.slice(0, 300)}`, code: "stt-failed" });
        return;
      }
      let parsed: { text?: string } = {};
      try {
        parsed = JSON.parse(text) as { text?: string };
      } catch {
        parsed = { text };
      }
      json(res, 200, { text: (parsed.text ?? "").trim(), model: WHISPER_MODEL });
    } catch (error) {
      json(res, 502, { error: `Could not reach the speech service: ${String(error)}`, code: "stt-unreachable" });
    }
    return;
  }

  // The agent panel's data. The browser never holds an MCP token: this service asks the gateway with
  // its own token and hands back only the context.
  if (req.method === "GET" && parts[0] === "rooms" && parts[2] === "agents" && parts.length === 3) {
    if (!GATEWAY_URL || !GATEWAY_TOKEN) {
      json(res, 200, { configured: false, reason: "No agent gateway is configured for this room service." });
      return;
    }
    try {
      const response = await fetch(`${GATEWAY_URL.replace(/\/+$/, "")}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${GATEWAY_TOKEN}`, "x-room": parts[1] },
        body: JSON.stringify({ jsonrpc: "2.0", id: "panel", method: "tools/call", params: { name: "board_context", arguments: {} } }),
        signal: AbortSignal.timeout(2500),
      });
      if (!response.ok) {
        json(res, 200, { configured: true, ok: false, reason: `The gateway answered ${response.status}.` });
        return;
      }
      const body = (await response.json()) as { result?: { content?: Array<{ text?: string }> } };
      const text = body.result?.content?.[0]?.text;
      const context = text ? (JSON.parse(text) as unknown) : null;
      json(res, 200, { configured: true, ok: true, context });
    } catch (error) {
      json(res, 200, { configured: true, ok: false, reason: error instanceof Error ? error.message : "The gateway did not answer." });
    }
    return;
  }

  if (req.method === "GET" && parts[0] === "rooms" && parts[2] === "state" && parts.length === 3) {
    const room = await loadRoom(parts[1]);
    json(res, 200, { update: Buffer.from(Y.encodeStateAsUpdate(room.doc)).toString("base64") });
    return;
  }

  // The preview the board service drew, behind the same membership check as the room itself.
  if (req.method === "GET" && parts[0] === "rooms" && parts[2] === "canvas" && parts[3]?.endsWith(".svg") && parts.length === 4) {
    const canvasId = decodeURIComponent(parts[3].slice(0, -4));
    const preview = await fetch(`${BOARD_URL}/canvas/${encodeURIComponent(previewKey(parts[1], canvasId))}.svg`, { signal: AbortSignal.timeout(4000) });
    res.writeHead(preview.status, { "content-type": preview.headers.get("content-type") ?? "image/svg+xml", "cache-control": "no-cache" });
    res.end(await preview.text());
    return;
  }

  // Every provider route needs to know whose key it is about. No owner, no answer.
  const owner = parts[0] === "providers" || parts[2] === "jobs" ? await ownerOf(req) : null;
  if (parts[0] === "providers") {
    if (!owner) {
      json(res, 401, { error: "owner_required", message: "Keys belong to a person. Sign in to use yours." });
      return;
    }
    if (req.method === "GET" && parts.length === 1) {
      json(res, 200, { providers: await listProviders(owner) });
      return;
    }
  }

  if (owner && req.method === "PUT" && parts[0] === "providers" && parts.length === 2) {
    const body = (await readBody(req, res)) as { key?: string } | null;
    if (!body) return;
    try {
      const info = await setProviderKey(owner, parts[1] as ProviderId, body.key ?? "");
      log("info", "provider key saved", { provider: parts[1], hint: info.hint });
      json(res, 200, { provider: info });
    } catch (error) {
      const message = error instanceof ProviderError ? error.message : "Could not save that key.";
      json(res, 400, { error: message });
    }
    return;
  }

  if (owner && req.method === "DELETE" && parts[0] === "providers" && parts.length === 2) {
    await deleteProviderKey(owner, parts[1] as ProviderId);
    log("info", "provider key removed", { provider: parts[1] });
    json(res, 200, { ok: true });
    return;
  }

  if (owner && req.method === "POST" && parts[0] === "providers" && parts[2] === "test" && parts.length === 3) {
    const config = PROVIDERS.find((entry) => entry.id === parts[1]);
    if (!config) {
      json(res, 404, { error: "unknown provider" });
      return;
    }
    const body = (await readBody(req, res)) as { model?: string } | null;
    if (!body) return;
    const result = await testProvider(owner, config.id, (config.needsKey && body.model?.trim()) || config.defaultModel);
    log(result.ok ? "info" : "warn", "provider tested", { provider: config.id, ok: result.ok });
    json(res, 200, result);
    return;
  }

  if (req.method === "POST" && parts[0] === "rooms" && parts[2] === "jobs" && parts.length === 3) {
    const body = (await readBody(req, res)) as {
      canvasId?: string;
      prompt?: string;
      by?: string;
      maxTokens?: number;
      provider?: ProviderId;
      model?: string;
    } | null;
    if (!body) return;
    if (typeof body.canvasId !== "string" || typeof body.prompt !== "string" || !body.canvasId || !body.prompt || body.prompt.length > 8000) {
      json(res, 400, { error: "canvasId and prompt are required, and a prompt may be at most 8000 characters" });
      return;
    }
    if (!jobRateOk(clientKey(req, owner))) {
      json(res, 429, {
        error: "too_many_jobs",
        message: `That is more than ${JOB_RATE_PER_MINUTE} drawings in a minute. Wait a moment and try again.`,
      });
      log("warn", "job rate limited", { room: parts[1] });
      return;
    }
    const providerId: ProviderId = body.provider ?? "local";
    const config = PROVIDERS.find((entry) => entry.id === providerId);
    if (!config) {
      json(res, 400, { error: "unknown provider" });
      return;
    }
    const job: Job = {
      id: `job-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`,
      room: parts[1],
      owner: owner ?? "unknown",
      canvasId: body.canvasId,
      prompt: body.prompt,
      provider: providerId,
      // This server knows which model it runs locally; the browser does not.
      model: (config.needsKey && body.model?.trim()) || config.defaultModel,
      ...(body.by ? { by: body.by } : {}),
      ...(Number(body.maxTokens) > 0 ? { maxTokens: Math.min(Number(body.maxTokens), 2048) } : {}),
      status: "queued",
      nodes: 0,
      edges: 0,
      createdAt: Date.now(),
      listeners: new Set(),
    };
    jobs.set(job.id, job);
    enqueue(job.room, job);
    json(res, 202, { jobId: job.id, status: job.status });
    return;
  }

  if (req.method === "GET" && parts[0] === "rooms" && parts[2] === "jobs" && parts.length === 4) {
    const job = jobs.get(parts[3]);
    if (!job || job.room !== parts[1]) {
      json(res, 404, { error: "no such job" });
      return;
    }
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      "access-control-allow-origin": "*",
    });
    res.write(`event: status\ndata: ${JSON.stringify({ status: job.status })}\n\n`);
    if (job.status === "done" || job.status === "failed") {
      res.write(`event: ${job.status === "done" ? "done" : "error"}\ndata: ${JSON.stringify(job.status === "done" ? { nodes: job.nodes, edges: job.edges } : { message: job.error })}\n\n`);
      res.end();
      return;
    }
    job.listeners.add(res);
    req.on("close", () => job.listeners.delete(res));
    return;
  }

  json(res, 404, { error: "not found" });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((error: unknown) => {
    log("error", "request failed", { path: req.url, error: String(error) });
    if (res.headersSent) res.end();
    else json(res, 500, { error: "internal", message: "Something went wrong on the server." });
  });
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
/** The answers that mean "no longer yours", as opposed to an auth service that is briefly away. */
const REVOKED = new Set(["not-a-member", "unauthenticated", "canvas-not-found"]);

server.on("upgrade", async (req, socket, head) => {
  // Read the path from the raw request: "//sync/room" is a protocol-relative URL to `new URL`,
  // which would read "sync" as a host name.
  const pathname = (req.url ?? "/").split("?")[0];
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] !== "sync" || !parts[1]) {
    socket.destroy();
    return;
  }
  const allowed = await authorizeCanvas(req, parts[1]);
  if (!allowed.ok) {
    log("warn", "refused a socket", { room: parts[1], reason: allowed.reason });
    socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
    socket.destroy();
    return;
  }
  let room: Room;
  try {
    room = await loadRoom(parts[1]);
  } catch (error) {
    log("error", "could not load room", { room: parts[1], error: String(error) });
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    room.sockets.add(ws);
    let clientId: number | null = null;

    ws.on("message", (data: Buffer) => {
      const decoder = decoding.createDecoder(new Uint8Array(data));
      const messageType = decoding.readVarUint(decoder);
      if (messageType === MSG_SYNC) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_SYNC);
        syncProtocol.readSyncMessage(decoder, encoder, room.doc, ws);
        if (encoding.length(encoder) > 1) ws.send(encoding.toUint8Array(encoder));
        return;
      }
      if (messageType === MSG_AWARENESS) {
        const update = decoding.readVarUint8Array(decoder);
        // Remember whose presence this is, so it can be cleared when the socket drops.
        const probe = decoding.createDecoder(update);
        const count = decoding.readVarUint(probe);
        if (count > 0 && clientId === null) clientId = decoding.readVarUint(probe);
        awarenessProtocol.applyAwarenessUpdate(room.awareness, update, ws);
      }
    });

    // Someone removed from the workspace loses the board they already have open, not just the next one.
    const recheck = setInterval(() => {
      void authorizeCanvas(req, room.name).then((again) => {
        if (!again.ok && REVOKED.has(again.reason ?? "")) ws.close(4003, "not a member of this canvas");
      });
    }, 60_000);

    ws.on("error", (error) => log("warn", "socket error", { room: room.name, error: error.message }));
    ws.on("close", () => {
      clearInterval(recheck);
      room.usedAt = Date.now();
      room.sockets.delete(ws);
      if (clientId !== null) awarenessProtocol.removeAwarenessStates(room.awareness, [clientId], "disconnect");
    });

    // Step one of the sync: tell the client what we have.
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_SYNC);
    syncProtocol.writeSyncStep1(encoder, room.doc);
    ws.send(encoding.toUint8Array(encoder));

    const states = room.awareness.getStates();
    if (states.size > 0) ws.send(encodeAwareness(room.awareness, [...states.keys()]));
  });
});

setInterval(() => {
  for (const room of rooms.values()) {
    void tidy(room);
    for (const socket of room.sockets) {
      if (socket.readyState === WebSocket.OPEN) socket.ping();
    }
  }
  for (const [id, job] of jobs) {
    if ((job.status === "done" || job.status === "failed") && Date.now() - job.createdAt > 10 * COMPACT_EVERY_MS) jobs.delete(id);
  }
  for (const [key, starts] of jobStarts) {
    if (starts.every((at) => Date.now() - at > 60_000)) jobStarts.delete(key);
  }
}, COMPACT_EVERY_MS).unref();

setInterval(() => {
  for (const room of rooms.values()) {
    if (room.awareness.getStates().size > 0) {
      const message = encodeAwareness(room.awareness, [...room.awareness.getStates().keys()]);
      for (const socket of room.sockets) {
        if (socket.readyState === WebSocket.OPEN) socket.send(message);
      }
    }
  }
}, PING_INTERVAL_MS).unref();

// A bad request must not take the whole service down with it.
process.on("unhandledRejection", (reason) => {
  log("error", "unhandled rejection", { error: String(reason) });
});
process.on("uncaughtException", (error) => {
  log("error", "uncaught exception", { error: error.message, stack: error.stack?.split("\n").slice(0, 4).join(" | ") });
});

process.on("SIGTERM", () => {
  void Promise.all([...rooms.values()].map((room) => compact(room))).finally(() => process.exit(0));
});

server.listen(PORT, () => {
  log("info", "room service up", { port: PORT, data: DATA_DIR, inference: INFERENCE_URL, board: BOARD_URL });
});

