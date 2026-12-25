// Serves the built app for the end-to-end check, with the same SPA fallback Vite uses.
import http from "node:http";
import net from "node:net";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = join(REPO, "apps/app/dist");
const PORT = Number(process.env.PORT ?? 5199);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".json": "application/json",
};

const AUTH = process.env.AUTH_URL ?? "http://127.0.0.1:8093";

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
    // The container proxies /api to the auth service; the test does the same, so the browser only ever
    // talks to its own origin and the session cookie stays same-site.
    if (url.pathname.startsWith("/api/")) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      try {
        const upstream = await fetch(`${AUTH}${url.pathname}${url.search}`, {
          method: req.method,
          headers: { ...req.headers, host: undefined },
          body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
        });
        const text = await upstream.text();
        const headers = {};
        upstream.headers.forEach((value, key) => {
          if (key === "content-encoding" || key === "transfer-encoding" || key === "content-length") return;
          headers[key] = value;
        });
        res.writeHead(upstream.status, headers).end(text);
      } catch (error) {
        res.writeHead(502, { "content-type": "application/json" }).end(JSON.stringify({ error: `auth unreachable: ${String(error)}` }));
      }
      return;
    }
    let file = path.join(ROOT, decodeURIComponent(url.pathname));
    if (url.pathname === "/" || !path.extname(file)) file = path.join(ROOT, "index.html");
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404, { "content-type": "text/plain" }).end("not found");
    }
  });

// The app container proxies /signal to the relay; this does the same so the browser's default
// relay address (its own origin) works in the test exactly as it does in the container.
server.on("upgrade", (req, socket, head) => {
  if (!req.url?.startsWith("/signal")) {
    socket.destroy();
    return;
  }
  const upstream = net.connect(4444, "127.0.0.1", () => {
    const path = req.url.replace(/^\/signal/, "") || "/";
    upstream.write(`${req.method} ${path} HTTP/1.1\r\n${Object.entries(req.headers).map(([key, value]) => `${key}: ${value}`).join("\r\n")}\r\n\r\n`);
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});

server.listen(PORT, () => console.log(`static server on :${PORT}`));
