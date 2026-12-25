/**
 * The board service.
 *
 * It owns geometry: Mermaid in, laid-out nodes and edges out. The room service asks for a layout
 * while a diagram streams, and the app asks for a picture when it wants a thumbnail. Doing this
 * once, here, means every client sees the same picture and no phone spends its battery on ELK.
 *
 *   POST /render          { canvasId, mermaid, final } -> { direction, nodes, edges, groups }
 *   GET  /canvas/:id.svg  a small preview of the last layout for that canvas
 *   GET  /health          { ok, version, canvases, lastRenderMs }
 */
import http from "node:http";
import { parseStreamingSource, layoutDiagram, type Diagram, type DiagramNode } from "../../../packages/diagram/src/index.ts";

const PORT = Number(process.env.PORT ?? 8092);
const VERSION = "0.1.0";

interface Rendered {
  diagram: Diagram;
  at: number;
}

const canvases = new Map<string, Rendered>();
// shortcut: previews live in memory and the oldest go first, store them if they must survive a restart.
const MAX_CANVASES = 500;
const BODY_LIMIT_BYTES = 256 * 1024;
let lastRenderMs = 0;

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*" });
  res.end(JSON.stringify(body));
}

async function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > BODY_LIMIT_BYTES) throw new Error("the body is too large");
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
}

function escapeXml(text: string): string {
  return text.replace(/[<>&"']/g, (char) => {
    switch (char) {
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "&":
        return "&amp;";
      case '"':
        return "&quot;";
      default:
        return "&apos;";
    }
  });
}

/** A preview wide enough to read at 220px, drawn from the same records the board draws. */
function toSvg(diagram: Diagram): string {
  if (diagram.nodes.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 130"><rect width="220" height="130" fill="#fff"/><text x="110" y="68" text-anchor="middle" font-family="system-ui" font-size="11" fill="#8b8691">nothing yet</text></svg>`;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of diagram.nodes) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + node.w);
    maxY = Math.max(maxY, node.y + node.h);
  }
  const pad = 12;
  const width = maxX - minX + pad * 2;
  const height = maxY - minY + pad * 2;
  const byId = new Map(diagram.nodes.map((node) => [node.id, node]));

  const lines = diagram.edges
    .map((edge) => {
      const from = byId.get(edge.from);
      const to = byId.get(edge.to);
      if (!from || !to) return "";
      const x1 = from.x + from.w / 2;
      const y1 = from.y + from.h / 2;
      const x2 = to.x + to.w / 2;
      const y2 = to.y + to.h / 2;
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#c9c3d0" stroke-width="1.2"/>`;
    })
    .join("");

  const boxes = diagram.nodes
    .map((node: DiagramNode) => {
      const fill = node.shape === "diam" ? "#f5f0fd" : "#ffffff";
      const stroke = node.shape === "diam" ? "#973be1" : "#dadada";
      const label = node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label;
      return [
        `<rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
        `<text x="${node.x + node.w / 2}" y="${node.y + node.h / 2 + 3.5}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10" fill="#1d1a22">${escapeXml(label)}</text>`,
      ].join("");
    })
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX - pad} ${minY - pad} ${width} ${height}" width="${Math.round(width)}" height="${Math.round(height)}">`,
    `<rect x="${minX - pad}" y="${minY - pad}" width="${width}" height="${height}" fill="#ffffff"/>`,
    lines,
    boxes,
    "</svg>",
  ].join("");
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const pathname = (req.url ?? "/").split("?")[0];

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    });
    res.end();
    return;
  }

  if (pathname === "/health") {
    json(res, 200, { ok: true, version: VERSION, canvases: canvases.size, lastRenderMs: Math.round(lastRenderMs) });
    return;
  }

  if (req.method === "POST" && pathname === "/render") {
    let body: Record<string, unknown>;
    try {
      body = await readJson(req);
    } catch {
      json(res, 400, { error: "the body is not JSON" });
      return;
    }
    const canvasId = typeof body.canvasId === "string" ? body.canvasId : "";
    const mermaid = typeof body.mermaid === "string" ? body.mermaid : "";
    const final = body.final === true;
    if (!canvasId || !mermaid) {
      json(res, 400, { error: "canvasId and mermaid are required" });
      return;
    }

    const started = performance.now();
    const parsed = parseStreamingSource(mermaid);
    if (!parsed.ok) {
      // A half-written stream is normal; an unreadable one gets a reason.
      json(res, 422, { error: "that Mermaid could not be read", canvasId });
      return;
    }
    const laid = await layoutDiagram(parsed.diagram);
    lastRenderMs = performance.now() - started;
    canvases.delete(canvasId);
    canvases.set(canvasId, { diagram: laid, at: Date.now() });
    if (canvases.size > MAX_CANVASES) canvases.delete(canvases.keys().next().value!);
    json(res, 200, {
      direction: laid.direction,
      nodes: laid.nodes,
      edges: laid.edges,
      groups: laid.groups,
      dropped: parsed.dropped,
      tookMs: Math.round(lastRenderMs),
    });
    return;
  }

  const preview = /^\/canvas\/([^/]+)\.svg$/.exec(pathname);
  if (req.method === "GET" && preview) {
    const rendered = canvases.get(decodeURIComponent(preview[1]));
    if (!rendered) {
      json(res, 404, { error: "no layout for that canvas yet" });
      return;
    }
    res.writeHead(200, {
      "content-type": "image/svg+xml",
      "cache-control": "no-cache",
      "access-control-allow-origin": "*",
    });
    res.end(toSvg(rendered.diagram));
    return;
  }

  json(res, 404, { error: "not found" });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((error: unknown) => {
    console.error("board request failed", error);
    if (res.headersSent) res.end();
    else json(res, error instanceof URIError ? 400 : 500, { error: "that request could not be handled" });
  });
});

server.listen(PORT, () => {
  console.log(`board service on :${PORT}`);
});
