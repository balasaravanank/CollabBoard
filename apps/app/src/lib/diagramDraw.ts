/**
 * Drawing the diagram layer on the board canvas.
 *
 * Nodes and edges are drawn with the same world transform as the freehand shapes, so zoom and
 * pan behave identically. Sizes come from the layout pass, so what was measured is what shows.
 */
import { NODE_FONT_SIZE, NODE_LINE_HEIGHT, wrapLabel } from "@collabboard/diagram";
import type { DiagramEdgeRecord, DiagramNodeRecord } from "@collabboard/diagram";

export interface DiagramTheme {
  surface: string;
  border: string;
  borderStrong: string;
  text: string;
  muted: string;
  accent: string;
  accentSoft: string;
  font: string;
}

const FALLBACK: DiagramTheme = {
  surface: "#ffffff",
  border: "#dadada",
  borderStrong: "#b3b3b3",
  text: "#0f0f0f",
  muted: "#525252",
  accent: "#973be1",
  accentSoft: "#f5f0fd",
  font: `500 ${NODE_FONT_SIZE}px Geist, ui-sans-serif, system-ui, sans-serif`,
};

/** Read the design tokens once, so the canvas matches the interface around it. */
export function readTheme(): DiagramTheme {
  if (typeof window === "undefined") return FALLBACK;
  const css = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    surface: read("--surface-panel", FALLBACK.surface),
    border: read("--neutral-4", FALLBACK.border),
    borderStrong: read("--neutral-6", FALLBACK.borderStrong),
    text: read("--text-standard", FALLBACK.text),
    muted: read("--text-metadata", FALLBACK.muted),
    accent: read("--buddy-9", FALLBACK.accent),
    accentSoft: read("--buddy-3", FALLBACK.accentSoft),
    font: FALLBACK.font,
  };
}

export interface DiagramGroup {
  id: string;
  nodes: DiagramNodeRecord[];
  edges: DiagramEdgeRecord[];
}

type Rect = { x: number; y: number; w: number; h: number };

function roundedRect(ctx: CanvasRenderingContext2D, r: Rect, radius: number): void {
  const radiusX = Math.min(radius, r.w / 2, r.h / 2);
  ctx.beginPath();
  ctx.moveTo(r.x + radiusX, r.y);
  ctx.lineTo(r.x + r.w - radiusX, r.y);
  ctx.quadraticCurveTo(r.x + r.w, r.y, r.x + r.w, r.y + radiusX);
  ctx.lineTo(r.x + r.w, r.y + r.h - radiusX);
  ctx.quadraticCurveTo(r.x + r.w, r.y + r.h, r.x + r.w - radiusX, r.y + r.h);
  ctx.lineTo(r.x + radiusX, r.y + r.h);
  ctx.quadraticCurveTo(r.x, r.y + r.h, r.x, r.y + r.h - radiusX);
  ctx.lineTo(r.x, r.y + radiusX);
  ctx.quadraticCurveTo(r.x, r.y, r.x + radiusX, r.y);
  ctx.closePath();
}

function polygon(ctx: CanvasRenderingContext2D, points: [number, number][]): void {
  ctx.beginPath();
  points.forEach(([x, y], index) => (index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
}

/** The outline for one node, drawn in the current path. */
function nodePath(ctx: CanvasRenderingContext2D, node: DiagramNodeRecord): void {
  const r: Rect = { x: node.x, y: node.y, w: node.w, h: node.h };
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  switch (node.shape) {
    case "stadium":
    case "fr-circ":
      roundedRect(ctx, r, r.h / 2);
      return;
    case "diam": {
      const pad = 6;
      polygon(ctx, [
        [cx, r.y - pad],
        [r.x + r.w + pad, cy],
        [cx, r.y + r.h + pad],
        [r.x - pad, cy],
      ]);
      return;
    }
    case "circle":
    case "dbl-circ":
    case "f-circ": {
      const radius = Math.max(r.w, r.h) / 2;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.closePath();
      return;
    }
    case "cyl": {
      const lip = 9;
      ctx.beginPath();
      ctx.moveTo(r.x, r.y + lip);
      ctx.quadraticCurveTo(cx, r.y - lip, r.x + r.w, r.y + lip);
      ctx.lineTo(r.x + r.w, r.y + r.h - lip);
      ctx.quadraticCurveTo(cx, r.y + r.h + lip, r.x, r.y + r.h - lip);
      ctx.closePath();
      return;
    }
    case "hex": {
      const inset = Math.min(r.w * 0.2, 18);
      polygon(ctx, [
        [r.x + inset, r.y],
        [r.x + r.w - inset, r.y],
        [r.x + r.w, cy],
        [r.x + r.w - inset, r.y + r.h],
        [r.x + inset, r.y + r.h],
        [r.x, cy],
      ]);
      return;
    }
    case "text":
      return;
    default:
      roundedRect(ctx, r, 10);
  }
}

function drawNode(ctx: CanvasRenderingContext2D, node: DiagramNodeRecord, theme: DiagramTheme): void {
  const decision = node.shape === "diam";
  ctx.save();
  if (node.shape !== "text") {
    nodePath(ctx, node);
    ctx.fillStyle = decision ? theme.accentSoft : theme.surface;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = decision ? theme.accent : theme.border;
    ctx.stroke();
  }

  const lines = wrapLabel(node.label);
  ctx.fillStyle = theme.text;
  ctx.font = theme.font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lineHeight = NODE_LINE_HEIGHT;
  const startY = node.y + node.h / 2 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, index) => {
    ctx.fillText(line, node.x + node.w / 2, startY + index * lineHeight);
  });
  ctx.restore();
}

function centerOf(node: DiagramNodeRecord): { x: number; y: number } {
  return { x: node.x + node.w / 2, y: node.y + node.h / 2 };
}

/** Where a line from the node's centre towards `towards` leaves the node's box. */
function anchor(node: DiagramNodeRecord, towards: { x: number; y: number }): { x: number; y: number } {
  const c = centerOf(node);
  const dx = towards.x - c.x;
  const dy = towards.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const halfW = node.w / 2 + 2;
  const halfH = node.h / 2 + 2;
  const scaleX = dx === 0 ? Infinity : halfW / Math.abs(dx);
  const scaleY = dy === 0 ? Infinity : halfH / Math.abs(dy);
  const scale = Math.min(scaleX, scaleY);
  return { x: c.x + dx * scale, y: c.y + dy * scale };
}

function arrowHead(
  ctx: CanvasRenderingContext2D,
  tip: { x: number; y: number },
  from: { x: number; y: number },
  color: string,
): void {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const size = 9;
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(tip.x - size * Math.cos(angle - 0.4), tip.y - size * Math.sin(angle - 0.4));
  ctx.lineTo(tip.x - size * Math.cos(angle + 0.4), tip.y - size * Math.sin(angle + 0.4));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function edgeColor(stroke: string, theme: DiagramTheme): string {
  return stroke === "thick" ? theme.text : theme.borderStrong;
}

function drawEdge(
  ctx: CanvasRenderingContext2D,
  edge: DiagramEdgeRecord,
  from: DiagramNodeRecord,
  to: DiagramNodeRecord,
  theme: DiagramTheme,
): void {
  if (edge.stroke === "invisible") return;
  const start = anchor(from, centerOf(to));
  const end = anchor(to, centerOf(from));
  const color = edgeColor(edge.stroke, theme);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = edge.stroke === "thick" ? 2.4 : 1.5;
  ctx.setLineDash(edge.stroke === "dotted" ? [5, 4] : []);
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dy) >= Math.abs(dx)) {
    ctx.bezierCurveTo(start.x, start.y + dy / 2, end.x, end.y - dy / 2, end.x, end.y);
  } else {
    ctx.bezierCurveTo(start.x + dx / 2, start.y, end.x - dx / 2, end.y, end.x, end.y);
  }
  ctx.stroke();
  ctx.restore();

  if (edge.endArrow) arrowHead(ctx, end, start, color);
  if (edge.startArrow) arrowHead(ctx, start, end, color);

  if (edge.label) {
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    ctx.save();
    ctx.font = "500 11px Geist, ui-sans-serif, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const width = ctx.measureText(edge.label).width + 12;
    ctx.fillStyle = theme.surface;
    roundedRect(ctx, { x: mid.x - width / 2, y: mid.y - 9, w: width, h: 18 }, 9);
    ctx.fill();
    ctx.fillStyle = theme.muted;
    ctx.fillText(edge.label, mid.x, mid.y);
    ctx.restore();
  }
}

/** Draw one diagram: edges under nodes, so a line never crosses a card. */
export function drawDiagram(ctx: CanvasRenderingContext2D, group: DiagramGroup, theme: DiagramTheme): void {
  const byId = new Map(group.nodes.map((node) => [node.id, node]));
  for (const edge of group.edges) {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to) continue;
    drawEdge(ctx, edge, from, to, theme);
  }
  for (const node of group.nodes) drawNode(ctx, node, theme);
}

/** The node under a world point, topmost last, or null. */
export function nodeAt(group: DiagramGroup, x: number, y: number): DiagramNodeRecord | null {
  for (let i = group.nodes.length - 1; i >= 0; i -= 1) {
    const node = group.nodes[i];
    if (x >= node.x && x <= node.x + node.w && y >= node.y && y <= node.y + node.h) return node;
  }
  return null;
}

/** Bounding box of a diagram, for fitting the view. */
export function groupBounds(group: DiagramGroup): { x: number; y: number; w: number; h: number } | null {
  if (group.nodes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of group.nodes) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + node.w);
    maxY = Math.max(maxY, node.y + node.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
