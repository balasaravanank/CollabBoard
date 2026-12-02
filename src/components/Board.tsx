import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from "react";
import type { Room } from "../lib/room";
import { transactLocal } from "../lib/room";
import type { Shape, ToolName, UserInfo } from "../lib/types";
import { FONT_STACK, PALETTE } from "../lib/types";
import { drawShape, hitTest } from "../lib/draw";
import { usePeers } from "../lib/usePeers";

interface Props {
  room: Room;
  user: UserInfo;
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

export function Board({ room, user }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<View>({ x: 0, y: 0, scale: 1 });
  const draftRef = useRef<Shape | null>(null);
  const lastSyncRef = useRef(0);
  const panRef = useRef<{ sx: number; sy: number; vx: number; vy: number } | null>(null);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const frameRef = useRef(0);
  const spaceRef = useRef(false);

  const [tool, setTool] = useState<ToolName>("pen");
  const [color, setColor] = useState(PALETTE[1]);
  const [size, setSize] = useState(SIZES[1]);
  const [view, setView] = useState<View>(viewRef.current);
  const [textEdit, setTextEdit] = useState<TextEdit | null>(null);
  const peers = usePeers(room);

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

    const all: Shape[] = Array.from(room.shapes.values());
    const draft = draftRef.current;
    const list = draft ? all.filter((s) => s.id !== draft.id).concat(draft) : all;
    list.sort((a, b) => a.z - b.z).forEach((s) => drawShape(ctx, s));
  }, [room]);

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
    schedulePaint();
    return () => room.shapes.unobserveDeep(schedulePaint);
  }, [room, schedulePaint]);

  useEffect(schedulePaint, [view, schedulePaint]);

  // Keyboard shortcuts. Ignored while typing in a field.
  useEffect(() => {
    const isTyping = (t: EventTarget | null) =>
      t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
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
        if (hitTest(s, x, y, tol)) doomed.push(id);
      });
      if (doomed.length === 0) return;
      transactLocal(room, () => doomed.forEach((id) => room.shapes.delete(id)));
    },
    [room],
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

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (textEdit) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toWorld(e.clientX, e.clientY);
    const panning = tool === "hand" || e.button === 1 || spaceRef.current;

    if (panning) {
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

    const base = { id: newId(), z: Date.now(), color, size };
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
    originRef.current = null;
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
    if (room.shapes.size === 0) return;
    if (!window.confirm("Clear the board for everyone in this room?")) return;
    transactLocal(room, () => room.shapes.clear());
  };

  const cursorClass = tool === "hand" ? "grab" : tool === "text" ? "text" : "crosshair";

  return (
    <div
      className="board"
      ref={containerRef}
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
        <button className="tool wide" title="Undo (Ctrl+Z)" onClick={() => room.undo.undo()}>
          Undo
        </button>
        <button className="tool wide" title="Redo (Ctrl+Shift+Z)" onClick={() => room.undo.redo()}>
          Redo
        </button>
        <button className="tool wide danger" onClick={clearBoard}>
          Clear
        </button>
      </div>

      <div className="zoom-badge" aria-live="polite">
        {Math.round(view.scale * 100)}% . signed in as {user.name}
      </div>
    </div>
  );
}
