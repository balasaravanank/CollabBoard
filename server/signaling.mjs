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

const wss = new WebSocketServer({ server });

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

wss.on("connection", (socket) => {
  socket.topics = new Set();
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

    switch (message.type) {
      case "subscribe":
        for (const name of message.topics ?? []) {
          if (typeof name !== "string") continue;
          if (!topics.has(name)) topics.set(name, new Set());
          topics.get(name).add(socket);
          socket.topics.add(name);
        }
        break;
      case "unsubscribe":
        for (const name of message.topics ?? []) {
          topics.get(name)?.delete(socket);
          socket.topics.delete(name);
        }
        break;
      case "publish": {
        const subscribers = topics.get(message.topic);
        if (!subscribers) break;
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
