import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from "react";
import type { Room } from "../lib/room";
import { STUDIO_ORIGIN, transactLocal } from "../lib/room";
import type { Shape, ToolName, UserInfo } from "../lib/types";
import { FONT_STACK, PALETTE } from "../lib/types";
import { drawShapes, hitTest } from "../lib/draw";
import { usePeers } from "../lib/usePeers";
import { moveNode } from "@collabboard/diagram";
import { readGroups, useDiagrams } from "../lib/diagrams";
import { Inspector, type AlignKind } from "./board/Inspector";
import { boundsOf } from "../lib/draw";
import { drawDiagram, groupBounds, nodeAt, readTheme } from "../lib/diagramDraw";

interface Props {
  room: Room;
  user: UserInfo;
  /** The canvas this board shows: its own shapes and the diagrams drawn for it. */
  canvasId: string;
}

interface View {
  x: number;
  y: number;
  scale: number;
}

interface TextEdit {
  /** World position of the text box. */
  wx: number;
  wy: number;
}

const SIZES = [2, 4, 8];
const MIN_SCALE = 0.2;
const MAX_SCALE = 4;
const SYNC_INTERVAL_MS = 40;

const TOOLS: { name: ToolName; label: string; key: string; icon: JSX.Element }[] = [
  {
    name: "select",
    label: "Select and move",
    key: "V",
    icon: <path d="M5 3l14 8-6 1.5L10 20 5 3z" />,
  },
  {
    name: "hand",
    label: "Move canvas",
    key: "H",
    icon: <path d="M8 13V6a1.5 1.5 0 0 1 3 0v5m0-1V4.5a1.5 1.5 0 0 1 3 0V11m0-4.5a1.5 1.5 0 0 1 3 0V13m0-3a1.5 1.5 0 0 1 3 0v4a7 7 0 0 1-7 7h-1a7 7 0 0 1-5.6-2.8L4 14.5a1.5 1.5 0 0 1 2.4-1.8L8 14" />,
  },
  { name: "pen", label: "Pen", key: "P", icon: <path d="M4 20l4-1 11-11a2.1 2.1 0 0 0-3-3L5 16l-1 4z" /> },
  { name: "rect", label: "Rectangle", key: "R", icon: <rect x="4" y="6" width="16" height="12" rx="2" /> },
  { name: "ellipse", label: "Ellipse", key: "O", icon: <ellipse cx="12" cy="12" rx="8" ry="6" /> },
  { name: "text", label: "Text", key: "T", icon: <path d="M5 6V4h14v2M12 4v16M9 20h6" /> },
  { name: "eraser", label: "Eraser", key: "E", icon: <path d="M7 20h12M5 14l8-8a2 2 0 0 1 3 0l3 3a2 2 0 0 1 0 3l-6 6H9l-4-4z" /> },
];

function newId(): string {
  return crypto.randomUUID();
}

export function Board({ room, user, canvasId }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<View>({ x: 0, y: 0, scale: 1 });
  const draftRef = useRef<Shape | null>(null);
  const themeRef = useRef(readTheme());
  const dragNodeRef = useRef<{ diagramId: string; nodeId: string; dx: number; dy: number } | null>(null);
  const lastNodeMoveRef = useRef(0);
  const lastSyncRef = useRef(0);
  const panRef = useRef<{ sx: number; sy: number; vx: number; vy: number } | null>(null);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const frameRef = useRef(0);
  const spaceRef = useRef(false);

  const [tool, setTool] = useState<ToolName>("select");
  const [color, setColor] = useState(PALETTE[1]);
  const [size, setSize] = useState(SIZES[1]);
  const [view, setView] = useState<View>(viewRef.current);
  const [textEdit, setTextEdit] = useState<TextEdit | null>(null);
  const peers = usePeers(room);
  const diagramGroups = useDiagrams(room);
  const groupsRef = useRef(diagramGroups);
  groupsRef.current = diagramGroups;

  // What is selected, and the two gestures that change it: moving the selection, and pulling a corner.
  const [selection, setSelection] = useState<string[]>([]);
  const moveRef = useRef<{ start: { x: number; y: number }; originals: Shape[] } | null>(null);
  const resizeRef = useRef<{ handle: string; start: { x: number; y: number }; originals: Shape[]; box: { x: number; y: number; w: number; h: number } } | null>(null);

  const shapesHere = useCallback(
    () => [...room.shapes.values()].filter((shape) => !shape.canvasId || shape.canvasId === canvasId),
    [room, canvasId],
  );

  const selectedShapes = useCallback(() => shapesHere().filter((shape) => selection.includes(shape.id)), [shapesHere, selection]);

  const selectionBox = useCallback(() => {
    const chosen = selectedShapes();
    if (chosen.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const shape of chosen) {
      const box = boundsOf(shape);
      minX = Math.min(minX, box.x);
      minY = Math.min(minY, box.y);
      maxX = Math.max(maxX, box.x + box.w);
      maxY = Math.max(maxY, box.y + box.h);
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }, [selectedShapes]);

  /** Translate a shape by a delta, whatever its kind. */
  const shifted = (shape: Shape, dx: number, dy: number): Shape => {
    if (shape.kind === "stroke") {
      const points = shape.points.map((value, index) => value + (index % 2 === 0 ? dx : dy));
      return { ...shape, points };
    }
    return { ...shape, x: shape.x + dx, y: shape.y + dy };
  };

  const applyColour = (colour: string) => {
    const chosen = selectedShapes();
    if (chosen.length === 0) return;
    transactLocal(room, () => chosen.forEach((shape) => room.shapes.set(shape.id, { ...shape, color: colour })));
  };

  const applySize = (size: number) => {
    const chosen = selectedShapes();
    if (chosen.length === 0) return;
    transactLocal(room, () => chosen.forEach((shape) => room.shapes.set(shape.id, { ...shape, size })));
  };

  const applyAlign = (kind: AlignKind) => {
    const box = selectionBox();
    const chosen = selectedShapes();
    if (!box || chosen.length === 0) return;
    transactLocal(room, () => {
      for (const shape of chosen) {
        const own = boundsOf(shape);
        let dx = 0;
        let dy = 0;
        if (kind === "left") dx = box.x - own.x;
        if (kind === "centre") dx = box.x + box.w / 2 - (own.x + own.w / 2);
        if (kind === "right") dx = box.x + box.w - (own.x + own.w);
        if (kind === "top") dy = box.y - own.y;
        if (kind === "middle") dy = box.y + box.h / 2 - (own.y + own.h / 2);
        if (kind === "bottom") dy = box.y + box.h - (own.y + own.h);
        if (dx || dy) room.shapes.set(shape.id, shifted(shape, dx, dy));
      }
    });
  };

  const applyOrder = (kind: "front" | "back") => {
    const chosen = selectedShapes();
    if (chosen.length === 0) return;
    const all = shapesHere();
    const top = all.reduce((max, shape) => Math.max(max, shape.z), 0);
    const bottom = all.reduce((min, shape) => Math.min(min, shape.z), Number.MAX_SAFE_INTEGER);
    transactLocal(room, () =>
      chosen.forEach((shape, index) => room.shapes.set(shape.id, { ...shape, z: kind === "front" ? top + index + 1 : bottom - index - 1 })),
    );
  };

  const removeSelected = () => {
    const chosen = selectedShapes();
    if (chosen.length === 0) return;
    transactLocal(room, () => chosen.forEach((shape) => room.shapes.delete(shape.id)));
    setSelection([]);
  };

  const updateView = useCallback((next: View) => {
    viewRef.current = next;
    setView(next);
  }, []);

  const toWorld = useCallback((clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    const v = viewRef.current;
    const sx = clientX - (rect?.left ?? 0);
    const sy = clientY - (rect?.top ?? 0);
    return { x: (sx - v.x) / v.scale, y: (sy - v.y) / v.scale };
  }, []);

  /** Repaint the canvas from the shared shapes plus the local draft. */
  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const v = viewRef.current;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr * v.scale, 0, 0, dpr * v.scale, dpr * v.x, dpr * v.y);

    // Only what can be seen is drawn. At 22% that is everything, at 100% on a big board it is a handful,
    // and the frame cost follows the visible work rather than the document size.
    const width = canvas.width / dpr;
    const height = canvas.height / dpr;
    const minX = -v.x / v.scale;
    const minY = -v.y / v.scale;
    const maxX = minX + width / v.scale;
    const maxY = minY + height / v.scale;
    const onScreen = (shape: Shape) => {
      const box = boundsOf(shape);
      return box.x + box.w >= minX && box.y + box.h >= minY && box.x <= maxX && box.y <= maxY;
    };

    if (typeof window !== "undefined") {
      const counters = ((window as unknown as { __cbRender?: Record<string, number> }).__cbRender ??= {});
      counters.boardPaints = (counters.boardPaints ?? 0) + 1;
    }

    const all: Shape[] = Array.from(room.shapes.values()).filter((s) => (!s.canvasId || s.canvasId === canvasId) && onScreen(s));
    const draft = draftRef.current;
    const list = draft ? all.filter((s) => s.id !== draft.id).concat(draft) : all;
    // Diagrams sit under the freehand layer: the generated structure is the base, marks go on top.
    for (const group of groupsRef.current) {
      if (group.id === canvasId) drawDiagram(ctx, group, themeRef.current);
    }
    drawShapes(ctx, list.sort((a, b) => a.z - b.z));
    // The count is written where the drawing happens, so it is always the truth of the last frame.
    canvas.dataset.shapes = String(list.length);
  }, [room, canvasId]);

  const schedulePaint = useCallback(() => {
    cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(paint);
  }, [paint]);

  // Keep the canvas pixel size in step with its container.
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(container.clientWidth * dpr);
      canvas.height = Math.floor(container.clientHeight * dpr);
      schedulePaint();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    return () => observer.disconnect();
  }, [schedulePaint]);

  // Repaint whenever the shared shapes change, from us or from a peer.
  useEffect(() => {
    room.shapes.observeDeep(schedulePaint);
    room.diagramNodes.observeDeep(schedulePaint);
    room.diagramEdges.observeDeep(schedulePaint);
    schedulePaint();
    return () => {
      room.shapes.unobserveDeep(schedulePaint);
      room.diagramNodes.unobserveDeep(schedulePaint);
      room.diagramEdges.unobserveDeep(schedulePaint);
    };
  }, [room, schedulePaint]);

  useEffect(schedulePaint, [view, schedulePaint]);
  // A diagram growing, or a node being dragged by someone else, repaints the canvas.
  useEffect(schedulePaint, [diagramGroups, schedulePaint]);

  // Keyboard shortcuts. Ignored while typing in a field.
  useEffect(() => {
    const isTyping = (t: EventTarget | null) =>
      t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      if (selection.length > 0 && (e.key === "Delete" || e.key === "Backspace")) {
        e.preventDefault();
        removeSelected();
        return;
      }
      if (selection.length > 0 && (e.key === "Escape")) {
        setSelection([]);
        return;
      }
      if (selection.length > 0 && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        const chosen = selectedShapes();
        transactLocal(room, () => chosen.forEach((shape) => room.shapes.set(shape.id, shifted(shape, dx, dy))));
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) room.undo.redo();
        else room.undo.undo();
        return;
      }
      if (e.code === "Space") {
        spaceRef.current = true;
        e.preventDefault();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const match = TOOLS.find((t) => t.key.toLowerCase() === e.key.toLowerCase());
      if (match) setTool(match.name);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") spaceRef.current = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [room]);

  const eraseAt = useCallback(
    (x: number, y: number) => {
      const tol = 8 / viewRef.current.scale;
      const doomed: string[] = [];
      room.shapes.forEach((s, id) => {
        if (s.canvasId && s.canvasId !== canvasId) return;
        if (hitTest(s, x, y, tol)) doomed.push(id);
      });
      if (doomed.length === 0) return;
      transactLocal(room, () => doomed.forEach((id) => room.shapes.delete(id)));
    },
    [room, canvasId],
  );

  /** Push the in-progress shape to peers, at most once per SYNC_INTERVAL_MS. */
  const syncDraft = useCallback(
    (force: boolean) => {
      const draft = draftRef.current;
      if (!draft) return;
      const now = performance.now();
      if (!force && now - lastSyncRef.current < SYNC_INTERVAL_MS) return;
      lastSyncRef.current = now;
      const snapshot: Shape = draft.kind === "stroke" ? { ...draft, points: [...draft.points] } : { ...draft };
      transactLocal(room, () => room.shapes.set(snapshot.id, snapshot));
    },
    [room],
  );

  /** Fit the view around one diagram, so a new one is never drawn off screen. */
  const focusDiagram = useCallback(
    (diagramId: string) => {
      const container = containerRef.current;
      if (!container) return;
      const group = readGroups(room).find((g) => g.id === diagramId);
      const bounds = group ? groupBounds(group) : null;
      if (!bounds || bounds.w === 0) return;
      const pad = 56;
      const width = Math.max(240, container.clientWidth);
      const scale = Math.min(
        1,
        Math.max(MIN_SCALE, Math.min((width - pad * 2) / Math.max(1, bounds.w), (container.clientHeight - pad * 2) / Math.max(1, bounds.h))),
      );
      updateView({
        scale,
        x: (width - bounds.w * scale) / 2 - bounds.x * scale,
        y: (container.clientHeight - bounds.h * scale) / 2 - bounds.y * scale,
      });
    },
    [room, updateView],
  );

  // The first time this canvas has something on it, put it in view instead of leaving it off screen.
  const hadContent = useRef(false);
  useEffect(() => {
    const hasContent = diagramGroups.some((group) => group.nodes.length > 0);
    if (hasContent && !hadContent.current) {
      hadContent.current = true;
      focusDiagram(canvasId);
    }
    if (!hasContent) hadContent.current = false;
  }, [diagramGroups, canvasId, focusDiagram]);

  // A canvas whose content is freehand shapes has no diagram group to fit, so it fits the shapes
  // themselves. Only this canvas's shapes count, the scale is clamped to a readable range, and the fit
  // reports what it saw, so an automatic view can never render the work unreadable.
  const FITTED = { min: 0.5, max: 1 };
  useEffect(() => {
    const container = containerRef.current;
    if (!container || hadContent.current) return;
    // A diagram group is what the person made, so it wins over loose shapes.
    if (readGroups(room).some((group) => group.id === canvasId && group.nodes.length > 0)) return;
    const shapes = [...room.shapes.values()].filter((shape) => !shape.canvasId || shape.canvasId === canvasId);
    if (shapes.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const shape of shapes) {
      const box = boundsOf(shape);
      minX = Math.min(minX, box.x);
      minY = Math.min(minY, box.y);
      maxX = Math.max(maxX, box.x + box.w);
      maxY = Math.max(maxY, box.y + box.h);
    }
    const pad = 56;
    const width = Math.max(240, container.clientWidth);
    const height = Math.max(240, container.clientHeight);
    const wanted = Math.min((width - pad * 2) / Math.max(1, maxX - minX), (height - pad * 2) / Math.max(1, maxY - minY));
    const scale = Math.max(FITTED.min, Math.min(FITTED.max, wanted));
    updateView({ scale, x: (width - (maxX - minX) * scale) / 2 - minX * scale, y: (height - (maxY - minY) * scale) / 2 - minY * scale });
    hadContent.current = true;
    console.info(
      `[board] fitted the opening view: ${shapes.length} shapes on ${canvasId}, box ${Math.round(maxX - minX)}x${Math.round(maxY - minY)} at ${Math.round(minX)},${Math.round(minY)}, wanted ${wanted.toFixed(2)}, scale ${scale.toFixed(2)}`,
    );
  }, [room, canvasId, updateView]);

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (textEdit) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toWorld(e.clientX, e.clientY);
    const panning = tool === "hand" || e.button === 1 || spaceRef.current;

    // Dragging a generated node edits the same record an agent writes, so both edits merge.
    if (!panning && tool === "select") {
      const groups = readGroups(room);
      for (let i = groups.length - 1; i >= 0; i -= 1) {
        const node = nodeAt(groups[i], p.x, p.y);
        if (node) {
          dragNodeRef.current = { diagramId: groups[i].id, nodeId: node.id, dx: p.x - node.x, dy: p.y - node.y };
          return;
        }
      }
    }

    if (!panning && tool === "select") {
      const tol = 8 / viewRef.current.scale;
      const hit = shapesHere()
        .filter((shape) => hitTest(shape, p.x, p.y, tol))
        .sort((a, b) => b.z - a.z)[0];
      if (hit) {
        const next = e.shiftKey
          ? selection.includes(hit.id)
            ? selection.filter((id) => id !== hit.id)
            : [...selection, hit.id]
          : selection.includes(hit.id)
            ? selection
            : [hit.id];
        setSelection(next);
        moveRef.current = { start: p, originals: shapesHere().filter((shape) => next.includes(shape.id)) };
        return;
      }
      if (selection.length > 0) setSelection([]);
    }

    if (panning || tool === "select") {
      const v = viewRef.current;
      panRef.current = { sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y };
      return;
    }
    if (tool === "eraser") {
      eraseAt(p.x, p.y);
      originRef.current = p;
      return;
    }
    if (tool === "text") {
      setTextEdit({ wx: p.x, wy: p.y });
      return;
    }

    const base = { id: newId(), z: Date.now(), color, size, canvasId };
    originRef.current = p;
    if (tool === "pen") {
      draftRef.current = { ...base, kind: "stroke", points: [p.x, p.y] };
    } else if (tool === "rect") {
      draftRef.current = { ...base, kind: "rect", x: p.x, y: p.y, w: 0, h: 0 };
    } else if (tool === "ellipse") {
      draftRef.current = { ...base, kind: "ellipse", x: p.x, y: p.y, w: 0, h: 0 };
    }
    syncDraft(true);
    schedulePaint();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = toWorld(e.clientX, e.clientY);
    room.provider.awareness.setLocalStateField("cursor", { x: p.x, y: p.y });

    const pan = panRef.current;
    if (pan) {
      updateView({ ...viewRef.current, x: pan.vx + (e.clientX - pan.sx), y: pan.vy + (e.clientY - pan.sy) });
      return;
    }
    const moving = moveRef.current;
    if (moving) {
      const dx = p.x - moving.start.x;
      const dy = p.y - moving.start.y;
      transactLocal(room, () => moving.originals.forEach((shape) => room.shapes.set(shape.id, shifted(shape, dx, dy))));
      schedulePaint();
      return;
    }

    const resizing = resizeRef.current;
    if (resizing) {
      const { box, handle, originals, start } = resizing;
      const dx = p.x - start.x;
      const dy = p.y - start.y;
      const left = handle.includes("w");
      const top = handle.includes("n");
      const nextW = Math.max(8, box.w + (left ? -dx : dx));
      const nextH = Math.max(8, box.h + (top ? -dy : dy));
      const sx = box.w === 0 ? 1 : nextW / box.w;
      const sy = box.h === 0 ? 1 : nextH / box.h;
      const anchorX = left ? box.x + box.w : box.x;
      const anchorY = top ? box.y + box.h : box.y;
      transactLocal(room, () =>
        originals.forEach((shape) => {
          const own = boundsOf(shape);
          const x = anchorX + (own.x - anchorX) * sx;
          const y = anchorY + (own.y - anchorY) * sy;
          if (shape.kind === "stroke") {
            const points = shape.points.map((value, index) => (index % 2 === 0 ? anchorX + (value - anchorX) * sx : anchorY + (value - anchorY) * sy));
            room.shapes.set(shape.id, { ...shape, points });
          } else if (shape.kind === "text") {
            room.shapes.set(shape.id, { ...shape, x, y, fontSize: Math.max(8, Math.round(shape.fontSize * Math.min(sx, sy))) });
          } else {
            room.shapes.set(shape.id, { ...shape, x, y, w: own.w * sx, h: own.h * sy });
          }
        }),
      );
      schedulePaint();
      return;
    }

    const dragged = dragNodeRef.current;
    if (dragged) {
      const now = performance.now();
      if (now - lastNodeMoveRef.current >= 24) {
        lastNodeMoveRef.current = now;
        moveNode(room.doc, dragged.diagramId, dragged.nodeId, Math.round(p.x - dragged.dx), Math.round(p.y - dragged.dy), STUDIO_ORIGIN);
      }
      return;
    }
    if (tool === "eraser" && originRef.current) {
      eraseAt(p.x, p.y);
      return;
    }
    const draft = draftRef.current;
    const origin = originRef.current;
    if (!draft || !origin) return;

    if (draft.kind === "stroke") {
      draft.points.push(p.x, p.y);
    } else if (draft.kind === "rect" || draft.kind === "ellipse") {
      draft.w = p.x - origin.x;
      draft.h = p.y - origin.y;
    }
    syncDraft(false);
    schedulePaint();
  };

  const finishPointer = () => {
    panRef.current = null;
    moveRef.current = null;
    resizeRef.current = null;
    originRef.current = null;
    dragNodeRef.current = null;
    const draft = draftRef.current;
    if (draft) {
      const tiny = (draft.kind === "rect" || draft.kind === "ellipse") && Math.abs(draft.w) < 3 && Math.abs(draft.h) < 3;
      if (tiny) {
        transactLocal(room, () => room.shapes.delete(draft.id));
      } else {
        syncDraft(true);
      }
      draftRef.current = null;
      schedulePaint();
    }
  };

  const onPointerLeave = () => room.provider.awareness.setLocalStateField("cursor", null);

  // Wheel zooms around the pointer. Hold nothing, just scroll.
  const onWheel = (e: ReactWheelEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const v = viewRef.current;
    const factor = Math.exp(-e.deltaY * 0.0015);
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor));
    const ratio = scale / v.scale;
    updateView({ scale, x: sx - (sx - v.x) * ratio, y: sy - (sy - v.y) * ratio });
  };

  const commitText = (value: string) => {
    const edit = textEdit;
    setTextEdit(null);
    const text = value.trim();
    if (!edit || !text) return;
    const shape: Shape = {
      id: newId(),
      z: Date.now(),
      canvasId,
      kind: "text",
      x: edit.wx,
      y: edit.wy,
      text,
      fontSize: 14 + size * 2,
      color,
      size,
    };
    transactLocal(room, () => room.shapes.set(shape.id, shape));
  };

  const clearBoard = () => {
    const mine = Array.from(room.shapes.values()).filter((shape) => !shape.canvasId || shape.canvasId === canvasId);
    if (mine.length === 0) return;
    if (!window.confirm("Clear this canvas for everyone in this room?")) return;
    transactLocal(room, () => mine.forEach((shape) => room.shapes.delete(shape.id)));
  };

  const cursorClass = tool === "hand" ? "grab" : tool === "select" ? "select" : tool === "text" ? "text" : "crosshair";

  return (
    <div
      className="board"
      ref={containerRef}
      data-diagram-nodes={diagramGroups.filter((group) => group.id === canvasId).reduce((total, group) => total + group.nodes.length, 0)}
      data-diagram-edges={diagramGroups.filter((group) => group.id === canvasId).reduce((total, group) => total + group.edges.length, 0)}
      style={{
        backgroundSize: `${24 * view.scale}px ${24 * view.scale}px`,
        backgroundPosition: `${view.x}px ${view.y}px`,
      }}
    >
      <canvas
        ref={canvasRef}
        className={`board-canvas cursor-${cursorClass}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onPointerLeave={onPointerLeave}
        onWheel={onWheel}
      />

      {peers.map((peer) =>
        peer.cursor ? (
          <div
            key={peer.clientId}
            className="remote-cursor"
            style={{
              transform: `translate(${peer.cursor.x * view.scale + view.x}px, ${peer.cursor.y * view.scale + view.y}px)`,
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill={peer.user.color} stroke="#fff" strokeWidth="1.5">
              <path d="M4 3l16 7-7 2-2 7z" />
            </svg>
            <span style={{ background: peer.user.color }}>{peer.user.name}</span>
          </div>
        ) : null,
      )}

      {textEdit && (
        <input
          className="text-input"
          autoFocus
          placeholder="Type, then press Enter"
          style={{
            left: textEdit.wx * view.scale + view.x,
            top: textEdit.wy * view.scale + view.y,
            color,
            fontFamily: FONT_STACK,
            fontSize: (14 + size * 2) * view.scale,
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitText(e.currentTarget.value);
            if (e.key === "Escape") setTextEdit(null);
          }}
          onBlur={(e) => commitText(e.currentTarget.value)}
        />
      )}

      <div className="toolbar" role="toolbar" aria-label="Drawing tools">
        {TOOLS.map((t) => (
          <button
            key={t.name}
            className={`tool ${tool === t.name ? "active" : ""}`}
            title={`${t.label} (${t.key})`}
            aria-label={t.label}
            aria-pressed={tool === t.name}
            onClick={() => setTool(t.name)}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              {t.icon}
            </svg>
          </button>
        ))}
        <span className="divider" />
        {PALETTE.map((c) => (
          <button
            key={c}
            className={`swatch ${color === c ? "active" : ""}`}
            style={{ background: c }}
            aria-label={`Color ${c}`}
            aria-pressed={color === c}
            onClick={() => setColor(c)}
          />
        ))}
        <span className="divider" />
        {SIZES.map((s) => (
          <button
            key={s}
            className={`tool size ${size === s ? "active" : ""}`}
            aria-label={`Stroke size ${s}`}
            aria-pressed={size === s}
            onClick={() => setSize(s)}
          >
            <span style={{ width: s * 2 + 2, height: s * 2 + 2 }} />
          </button>
        ))}
        <span className="divider" />
        <button className="tool" title="Undo (Ctrl+Z)" aria-label="Undo" onClick={() => room.undo.undo()}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 7L4 12l5 5" />
            <path d="M4 12h9a5 5 0 0 1 0 10h-2" />
          </svg>
        </button>
        <button className="tool" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" onClick={() => room.undo.redo()}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 7l5 5-5 5" />
            <path d="M20 12h-9a5 5 0 0 0 0 10h2" />
          </svg>
        </button>
        <button className="tool-clear" onClick={clearBoard} title="Clear this canvas">
          Clear
        </button>
      </div>

      {(() => {
        const box = selectionBox();
        if (!box || selection.length === 0) return null;
        const left = box.x * view.scale + view.x;
        const top = box.y * view.scale + view.y;
        return (
          <div className="board-selection" style={{ left, top, width: box.w * view.scale, height: box.h * view.scale }} aria-hidden="true">
            {["nw", "ne", "sw", "se"].map((handle) => (
              <span
                key={handle}
                className={`board-handle is-${handle}`}
                onPointerDown={(event) => {
                  event.stopPropagation();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  resizeRef.current = { handle, start: toWorld(event.clientX, event.clientY), originals: selectedShapes(), box };
                }}
              />
            ))}
          </div>
        );
      })()}

      <Inspector
        count={selection.length}
        colour={selectedShapes()[0]?.color ?? null}
        size={selectedShapes()[0]?.size ?? null}
        onColour={applyColour}
        onSize={applySize}
        onAlign={applyAlign}
        onOrder={applyOrder}
        onDelete={removeSelected}
        onClear={() => setSelection([])}
      />

      <div className="zoom-badge" aria-live="polite">
        {Math.round(view.scale * 100)}% · {user.name}
      </div>
    </div>
  );
}
