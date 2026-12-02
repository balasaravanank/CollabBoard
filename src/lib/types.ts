/** Shared data model. Everything here is plain JSON so Yjs can sync it. */

export type ToolName = "pen" | "rect" | "ellipse" | "text" | "eraser" | "hand";

interface ShapeBase {
  id: string;
  /** Creation time in ms. Used as z-order so newer shapes draw on top. */
  z: number;
  color: string;
  size: number;
}

export interface StrokeShape extends ShapeBase {
  kind: "stroke";
  /** Flat list of coordinates: [x0, y0, x1, y1, ...]. */
  points: number[];
}

export interface RectShape extends ShapeBase {
  kind: "rect";
  x: number;
  y: number;
  /** Width and height may be negative while dragging. */
  w: number;
  h: number;
}

export interface EllipseShape extends ShapeBase {
  kind: "ellipse";
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TextShape extends ShapeBase {
  kind: "text";
  x: number;
  y: number;
  text: string;
  fontSize: number;
}

export type Shape = StrokeShape | RectShape | EllipseShape | TextShape;

export type TaskStatus = "todo" | "doing" | "done";

/** P0 is the most urgent, P3 the least. */
export type Priority = "P0" | "P1" | "P2" | "P3";

export const PRIORITIES: Priority[] = ["P0", "P1", "P2", "P3"];

export interface Subtask {
  id: string;
  text: string;
  done: boolean;
}

export interface Task {
  id: string;
  title: string;
  /** The assignee. Usually the name of a collaborator. Kept as "owner" so older rooms still load. */
  owner: string;
  /** ISO date (YYYY-MM-DD) or an empty string for no due date. */
  due: string;
  status: TaskStatus;
  createdAt: number;
  /** Fields below were added with industry planning. Older tasks may lack them, see normalizeTask. */
  priority?: Priority;
  labels?: string[];
  /** Story points, or null when not estimated. */
  points?: number | null;
  subtasks?: Subtask[];
  /** Sprint id, or an empty string for the backlog. */
  sprintId?: string;
  /** Milestone id, or an empty string for none. */
  milestoneId?: string;
}

export interface Sprint {
  id: string;
  name: string;
  /** ISO dates (YYYY-MM-DD). */
  start: string;
  end: string;
}

export interface Milestone {
  id: string;
  title: string;
  /** Target ISO date (YYYY-MM-DD). */
  date: string;
  done: boolean;
}

export interface UserInfo {
  name: string;
  color: string;
}

export interface CursorState {
  x: number;
  y: number;
}

export interface Peer {
  clientId: number;
  user: UserInfo;
  cursor: CursorState | null;
}

export const PALETTE = [
  "#16181d",
  "#2f6bff",
  "#e5484d",
  "#30a46c",
  "#f5a524",
  "#8e4ec6",
];

export const FONT_STACK = "Switzer, system-ui, -apple-system, 'Segoe UI', sans-serif";
