// A stand-in for llama.cpp during tests: same endpoint, same SSE shape, a fixed answer.
import http from "node:http";

const ANSWER = `flowchart LR
idea[Write an idea] --> parse[Parse each line]
parse --> layout[Lay it out]
layout --> board[Shared board]
board --> peer[Second browser sees it]
parse -.-> retry[Retry a bad line]`;

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "POST, OPTIONS, GET",
};

const server = http.createServer((req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS).end();
    return;
  }
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "text/plain" }).end("ok");
    return;
  }
  if (req.method !== "POST" || !req.url?.startsWith("/v1/chat/completions")) {
    res.writeHead(404, CORS).end("not found");
    return;
  }
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    try {
      JSON.parse(body);
    } catch {
      res.writeHead(400, CORS).end("bad json");
      return;
    }
    res.writeHead(200, { ...CORS, "content-type": "text/event-stream", "cache-control": "no-cache" });
    const pieces = ANSWER.match(/.{1,18}/gs) ?? [];
    let index = 0;
    const timer = setInterval(() => {
      if (index >= pieces.length) {
        clearInterval(timer);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`);
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: pieces[index] } }] })}\n\n`);
      index += 1;
    }, 25);
    res.on("close", () => clearInterval(timer));
  });
});

server.listen(8090, () => console.log("mock model on :8090"));
