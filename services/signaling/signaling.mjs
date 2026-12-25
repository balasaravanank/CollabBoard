// CollabBoard signaling relay.
//
// Browsers use this server only to find each other. Once two browsers have
// exchanged WebRTC handshakes through it, board data flows directly between
// them. The relay never stores anything, and with the room key in the invite
// link, the handshake messages it forwards are encrypted too.
//
// Protocol (same as the y-webrtc reference server):
//   { type: "subscribe",   topics: [...] }
//   { type: "unsubscribe", topics: [...] }
//   { type: "publish",     topic, ... }   -> forwarded to the other subscribers
//   { type: "ping" }                      -> { type: "pong" }

import http from "node:http";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.PORT ?? 4444);
const AUTH_URL = process.env.AUTH_URL ?? "";
const SERVICE_TOKEN = process.env.SERVICE_TOKEN ?? "dev-service-token";
// The relay only introduces peers. When an auth service is configured it refuses to introduce anyone to a
// canvas they are not a member of, so a guessed room id is not a way into a board.
const AUTH_REQUIRED = process.env.AUTH_REQUIRED === "1";
const PING_INTERVAL_MS = 30_000;

/** topic name -> set of connected sockets */
const topics = new Map();

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
    return;
  }
  res.writeHead(200, { "content-type": "text/plain" });
  res.end("CollabBoard signaling relay. Connect with a WebSocket.\n");
});

const wss = new WebSocketServer({ server, maxPayload: 256 * 1024 });

/**
 * Ask the auth service whether this socket's session may join this canvas.
 *
 * The cookie arrives with the WebSocket handshake, because the relay is served from the app's own origin.
 * One answer is cached per socket per topic: a reconnect re-asks, a running session does not hammer it.
 */
async function mayJoin(socket, topic) {
  if (!AUTH_REQUIRED) return true;
  // The app names its topics "collabboard-<canvas id>"; the auth service knows only the canvas id.
  const canvasId = String(topic).replace(/^collabboard-/, "");
  const cache = socket.allowed ?? (socket.allowed = new Map());
  if (cache.has(canvasId)) return cache.get(canvasId);
  if (!AUTH_URL) {
    cache.set(canvasId, false);
    return false;
  }
  try {
    const response = await fetch(`${AUTH_URL.replace(/\/+$/, "")}/api/session/check?canvas=${encodeURIComponent(canvasId)}`, {
      headers: { cookie: socket.cookie ?? "", "x-collabboard-service-token": SERVICE_TOKEN },
      signal: AbortSignal.timeout(4000),
    });
    cache.set(canvasId, response.ok);
    return response.ok;
  } catch {
    cache.set(canvasId, false);
    return false;
  }
}

function send(socket, message) {
  if (socket.readyState === socket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

function leaveAll(socket) {
  for (const name of socket.topics) {
    const subscribers = topics.get(name);
    if (!subscribers) continue;
    subscribers.delete(socket);
    if (subscribers.size === 0) topics.delete(name);
  }
  socket.topics.clear();
}

wss.on("connection", (socket, request) => {
  socket.topics = new Set();
  socket.cookie = request.headers.cookie ?? "";
  socket.alive = true;

  socket.on("pong", () => {
    socket.alive = true;
  });

  socket.on("message", (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return; // Ignore anything that is not JSON.
    }
    if (!message || typeof message.type !== "string") return;
    const names = Array.isArray(message.topics) ? message.topics.filter((name) => typeof name === "string") : [];

    switch (message.type) {
      case "subscribe": {
        void (async () => {
          for (const name of names) {
            if (!(await mayJoin(socket, name))) {
              send(socket, { type: "error", code: "not-a-member", topic: name });
              socket.close(4003, "not a member of this canvas");
              return;
            }
            if (socket.readyState !== socket.OPEN) return;
            if (!topics.has(name)) topics.set(name, new Set());
            topics.get(name).add(socket);
            socket.topics.add(name);
          }
        })();
        break;
      }
      case "unsubscribe":
        for (const name of names) {
          topics.get(name)?.delete(socket);
          socket.topics.delete(name);
        }
        break;
      case "publish": {
        const subscribers = topics.get(message.topic);
        // Only someone who was allowed to subscribe may speak on a topic.
        if (!subscribers?.has(socket)) break;
        message.clients = subscribers.size;
        for (const peer of subscribers) {
          if (peer !== socket) send(peer, message);
        }
        break;
      }
      case "ping":
        send(socket, { type: "pong" });
        break;
      default:
        break;
    }
  });

  socket.on("close", () => leaveAll(socket));
  socket.on("error", () => leaveAll(socket));
});

// Drop sockets that stopped answering, so dead tabs do not pile up.
const sweep = setInterval(() => {
  for (const socket of wss.clients) {
    if (!socket.alive) {
      socket.terminate();
      continue;
    }
    socket.alive = false;
    socket.ping();
  }
}, PING_INTERVAL_MS);

wss.on("close", () => clearInterval(sweep));

server.listen(PORT, () => {
  console.log(`CollabBoard signaling relay listening on :${PORT}`);
});
