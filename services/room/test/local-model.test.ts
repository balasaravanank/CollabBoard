import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { extractMermaid } from "../../../packages/diagram/src/stream.ts";
import { streamFromProvider } from "../src/providers.ts";

test("Local asks for the named model and survives an answer wrapped in a code fence", async () => {
  let asked: { model?: string } = {};
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const request = JSON.parse(body) as { model: string; stop: string[] };
    asked = request;
    let answer = "```mermaid\nflowchart LR\na[Start] --> b[End]\n```\n";
    for (const stop of request.stop) answer = answer.split(stop)[0];
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: answer } }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  process.env.INFERENCE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let text = "";
  for await (const chunk of streamFromProvider({ owner: "x", provider: "local", model: "qwen2.5:7b", prompt: "hi", maxTokens: 50 })) text += chunk;
  server.close();
  assert.equal(asked.model, "qwen2.5:7b");
  assert.match(extractMermaid(text, true).source, /a\[Start\] --> b\[End\]/);
});
