// A stand-in for faster-whisper-server: same endpoint, same JSON shape, a fixed sentence.
import http from "node:http";

const server = http.createServer((req, res) => {
  if (req.method === "GET") {
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "ok" }));
    return;
  }
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const bytes = Buffer.concat(chunks).length;
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ text: `Draw the approval flow (${bytes} bytes of audio)` }));
  });
});

server.listen(Number(process.env.PORT ?? 8095), () => console.log(`stub whisper on :${process.env.PORT ?? 8095}`));
