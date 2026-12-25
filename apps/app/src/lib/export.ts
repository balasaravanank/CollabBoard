import type { Shape } from "./types";
import { boundsOf, drawShape } from "./draw";
import { drawDiagram, readTheme, type DiagramGroup } from "./diagramDraw";

const PADDING = 48;
const SCALE = 2;

function renderToCanvas(shapes: Shape[], groups: DiagramGroup[] = []): HTMLCanvasElement {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of shapes) {
    const b = boundsOf(s);
    const pad = s.size;
    minX = Math.min(minX, b.x - pad);
    minY = Math.min(minY, b.y - pad);
    maxX = Math.max(maxX, b.x + b.w + pad);
    maxY = Math.max(maxY, b.y + b.h + pad);
  }
  for (const group of groups) {
    for (const node of group.nodes) {
      minX = Math.min(minX, node.x);
      minY = Math.min(minY, node.y);
      maxX = Math.max(maxX, node.x + node.w);
      maxY = Math.max(maxY, node.y + node.h);
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    minX = 0;
    minY = 0;
    maxX = 640;
    maxY = 400;
  }
  const width = Math.max(1, Math.ceil(maxX - minX + PADDING * 2));
  const height = Math.max(1, Math.ceil(maxY - minY + PADDING * 2));

  const canvas = document.createElement("canvas");
  canvas.width = width * SCALE;
  canvas.height = height * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(SCALE, 0, 0, SCALE, (PADDING - minX) * SCALE, (PADDING - minY) * SCALE);
  const theme = readTheme();
  for (const group of groups) drawDiagram(ctx, group, theme);
  [...shapes].sort((a, b) => a.z - b.z).forEach((s) => drawShape(ctx, s));
  return canvas;
}

function download(url: string, filename: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function exportPng(shapes: Shape[], groups: DiagramGroup[] = [], name = "collabboard"): void {
  const canvas = renderToCanvas(shapes, groups);
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    download(url, `${name}.png`);
    URL.revokeObjectURL(url);
  }, "image/png");
}

export async function exportPdf(shapes: Shape[], groups: DiagramGroup[] = [], name = "collabboard"): Promise<void> {
  // Loaded on demand so the PDF library never slows down the first paint.
  const { jsPDF } = await import("jspdf");
  const canvas = renderToCanvas(shapes, groups);
  const w = canvas.width / SCALE;
  const h = canvas.height / SCALE;
  const pdf = new jsPDF({ orientation: w >= h ? "landscape" : "portrait", unit: "px", format: [w, h] });
  pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, w, h);
  pdf.save(`${name}.pdf`);
}
