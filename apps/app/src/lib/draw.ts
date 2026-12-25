import type { Shape } from "./types";
import { FONT_STACK } from "./types";

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Draw one shape onto a canvas that already has its world transform applied. */
export function drawShape(ctx: CanvasRenderingContext2D, s: Shape): void {
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  ctx.lineWidth = s.size;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  switch (s.kind) {
    case "stroke": {
      const p = s.points;
      if (p.length < 2) return;
      if (p.length === 2) {
        ctx.beginPath();
        ctx.arc(p[0], p[1], s.size / 2, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      // Smooth the line by curving through the midpoints of each segment.
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      for (let i = 2; i + 1 < p.length; i += 2) {
        const mx = (p[i - 2] + p[i]) / 2;
        const my = (p[i - 1] + p[i + 1]) / 2;
        ctx.quadraticCurveTo(p[i - 2], p[i - 1], mx, my);
      }
      ctx.lineTo(p[p.length - 2], p[p.length - 1]);
      ctx.stroke();
      return;
    }
    case "rect": {
      const b = normalize(s.x, s.y, s.w, s.h);
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      return;
    }
    case "ellipse": {
      const b = normalize(s.x, s.y, s.w, s.h);
      ctx.beginPath();
      ctx.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
      return;
    }
    case "text": {
      ctx.font = `600 ${s.fontSize}px ${FONT_STACK}`;
      ctx.textBaseline = "top";
      ctx.fillText(s.text, s.x, s.y);
      return;
    }
  }
}

/**
 * Draw a whole layer in one pass.
 *
 * Rectangles and ellipses are collected per colour and width, then stroked as one path per style, so a
 * drag over a thousand shapes issues a handful of draw calls instead of a thousand. Strokes and text keep
 * their own path and are drawn individually.
 */
export function drawShapes(ctx: CanvasRenderingContext2D, shapes: Shape[]): void {
  const rects = new Map<string, { color: string; size: number; boxes: Bounds[] }>();
  const ellipses = new Map<string, { color: string; size: number; boxes: Bounds[] }>();
  const rest: Shape[] = [];

  for (const shape of shapes) {
    if (shape.kind === "rect" || shape.kind === "ellipse") {
      const key = `${shape.color}|${shape.size}`;
      const bucket = shape.kind === "rect" ? rects : ellipses;
      const entry = bucket.get(key) ?? { color: shape.color, size: shape.size, boxes: [] };
      entry.boxes.push(normalize(shape.x, shape.y, shape.w, shape.h));
      bucket.set(key, entry);
    } else {
      rest.push(shape);
    }
  }

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const entry of rects.values()) {
    ctx.strokeStyle = entry.color;
    ctx.lineWidth = entry.size;
    ctx.beginPath();
    for (const box of entry.boxes) ctx.rect(box.x, box.y, box.w, box.h);
    ctx.stroke();
  }
  for (const entry of ellipses.values()) {
    ctx.strokeStyle = entry.color;
    ctx.lineWidth = entry.size;
    ctx.beginPath();
    for (const box of entry.boxes) ctx.ellipse(box.x + box.w / 2, box.y + box.h / 2, box.w / 2, box.h / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const shape of rest) drawShape(ctx, shape);
}

export function normalize(x: number, y: number, w: number, h: number): Bounds {
  return { x: w < 0 ? x + w : x, y: h < 0 ? y + h : y, w: Math.abs(w), h: Math.abs(h) };
}

/** Axis-aligned bounding box of a shape, in world coordinates. */
export function boundsOf(s: Shape): Bounds {
  switch (s.kind) {
    case "stroke": {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = 0; i + 1 < s.points.length; i += 2) {
        minX = Math.min(minX, s.points[i]);
        maxX = Math.max(maxX, s.points[i]);
        minY = Math.min(minY, s.points[i + 1]);
        maxY = Math.max(maxY, s.points[i + 1]);
      }
      if (minX === Infinity) return { x: 0, y: 0, w: 0, h: 0 };
      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }
    case "rect":
    case "ellipse":
      return normalize(s.x, s.y, s.w, s.h);
    case "text":
      // Rough width estimate. Good enough for hit testing and export padding.
      return { x: s.x, y: s.y, w: s.text.length * s.fontSize * 0.58, h: s.fontSize * 1.25 };
  }
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** True when the point (x, y) is within `tol` world units of the shape. */
export function hitTest(s: Shape, x: number, y: number, tol: number): boolean {
  switch (s.kind) {
    case "stroke": {
      const p = s.points;
      if (p.length === 2) return Math.hypot(x - p[0], y - p[1]) <= tol + s.size;
      for (let i = 0; i + 3 < p.length; i += 2) {
        if (distToSegment(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= tol + s.size / 2) return true;
      }
      return false;
    }
    case "rect": {
      const b = normalize(s.x, s.y, s.w, s.h);
      const inside = x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol;
      const innerW = b.w - tol * 2;
      const innerH = b.h - tol * 2;
      const deep =
        innerW > 0 && innerH > 0 && x > b.x + tol && x < b.x + b.w - tol && y > b.y + tol && y < b.y + b.h - tol;
      return inside && !deep;
    }
    case "ellipse": {
      const b = normalize(s.x, s.y, s.w, s.h);
      const rx = b.w / 2 || 1;
      const ry = b.h / 2 || 1;
      const nx = (x - (b.x + rx)) / rx;
      const ny = (y - (b.y + ry)) / ry;
      const d = Math.hypot(nx, ny);
      const edge = tol / Math.min(rx, ry);
      return Math.abs(d - 1) <= edge;
    }
    case "text": {
      const b = boundsOf(s);
      return x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol;
    }
  }
}
