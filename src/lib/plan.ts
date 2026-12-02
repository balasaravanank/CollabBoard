import { useEffect, useState } from "react";
import * as Y from "yjs";
import type { Room } from "./room";
import { LOCAL_ORIGIN } from "./room";
import type { Milestone, Priority, Sprint, Task, TaskStatus } from "./types";

/**
 * Planning model helpers: normalizing tasks from older rooms, change hooks,
 * writers, filtering and date labels. Everything lives in the shared Yjs doc,
 * so it works offline and merges when peers reconnect.
 */

const DAY_MS = 86_400_000;

/** A task with every planning field filled in. */
export type FullTask = Required<Task>;

export function newTask(title: string, status: TaskStatus, sprintId = ""): Task {
  return {
    id: crypto.randomUUID(),
    title,
    owner: "",
    due: "",
    status,
    createdAt: Date.now(),
    priority: "P2",
    labels: [],
    points: null,
    subtasks: [],
    sprintId,
    milestoneId: "",
  };
}

/** Fill defaults so tasks created before planning existed still render. */
export function normalizeTask(task: Task): FullTask {
  return {
    ...task,
    priority: task.priority ?? "P2",
    labels: task.labels ?? [],
    points: task.points ?? null,
    subtasks: task.subtasks ?? [],
    sprintId: task.sprintId ?? "",
    milestoneId: task.milestoneId ?? "",
  };
}

/** Subscribe to a Yjs map and return its values, sorted. */
function useMapValues<T>(map: Y.Map<T>, sort: (a: T, b: T) => number): T[] {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    const read = () => setItems(Array.from(map.values()).sort(sort));
    read();
    map.observe(read);
    return () => map.unobserve(read);
  }, [map]);
  return items;
}

const byCreated = (a: Task, b: Task) => a.createdAt - b.createdAt;
const bySprintStart = (a: Sprint, b: Sprint) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name);
const byMilestoneDate = (a: Milestone, b: Milestone) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title);

export function useTasks(room: Room): FullTask[] {
  return useMapValues(room.tasks, byCreated).map(normalizeTask);
}
export function useSprints(room: Room): Sprint[] {
  return useMapValues(room.sprints, bySprintStart);
}
export function useMilestones(room: Room): Milestone[] {
  return useMapValues(room.milestones, byMilestoneDate);
}

/** The shared project name. Empty until someone sets it. */
export function useProjectName(room: Room): string {
  const [name, setName] = useState("");
  useEffect(() => {
    const read = () => setName(room.meta.get("projectName") ?? "");
    read();
    room.meta.observe(read);
    return () => room.meta.unobserve(read);
  }, [room]);
  return name;
}

export function setProjectName(room: Room, name: string): void {
  room.doc.transact(() => room.meta.set("projectName", name), LOCAL_ORIGIN);
}

export function saveTask(room: Room, task: Task): void {
  room.doc.transact(() => room.tasks.set(task.id, task), LOCAL_ORIGIN);
}

export function deleteTask(room: Room, id: string): void {
  room.doc.transact(() => room.tasks.delete(id), LOCAL_ORIGIN);
}

export function saveSprint(room: Room, sprint: Sprint): void {
  room.doc.transact(() => room.sprints.set(sprint.id, sprint), LOCAL_ORIGIN);
}

/** Delete a sprint and send its tasks back to the backlog in one transaction. */
export function deleteSprint(room: Room, id: string): void {
  room.doc.transact(() => {
    room.tasks.forEach((task) => {
      if (task.sprintId === id) room.tasks.set(task.id, { ...task, sprintId: "" });
    });
    room.sprints.delete(id);
  }, LOCAL_ORIGIN);
}

export function saveMilestone(room: Room, milestone: Milestone): void {
  room.doc.transact(() => room.milestones.set(milestone.id, milestone), LOCAL_ORIGIN);
}

/** Delete a milestone and detach its tasks in one transaction. */
export function deleteMilestone(room: Room, id: string): void {
  room.doc.transact(() => {
    room.tasks.forEach((task) => {
      if (task.milestoneId === id) room.tasks.set(task.id, { ...task, milestoneId: "" });
    });
    room.milestones.delete(id);
  }, LOCAL_ORIGIN);
}

// ---------- Dates ----------

export function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Parse an ISO date (YYYY-MM-DD) as local midnight. Returns NaN when empty or invalid. */
export function parseDay(iso: string): number {
  if (!iso) return NaN;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}

export function toIso(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatDay(iso: string): string {
  const ms = parseDay(iso);
  if (Number.isNaN(ms)) return "No date";
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export type DueTone = "none" | "late" | "today" | "soon" | "ok";

/** Human label for a due date, plus a tone used for styling. */
export function dueLabel(due: string): { text: string; tone: DueTone } {
  if (!due) return { text: "No due date", tone: "none" };
  const days = Math.round((parseDay(due) - startOfToday()) / DAY_MS);
  if (days < 0) return { text: `Overdue by ${-days} day${days === -1 ? "" : "s"}`, tone: "late" };
  if (days === 0) return { text: "Due today", tone: "today" };
  if (days === 1) return { text: "Due tomorrow", tone: "soon" };
  return { text: `Due in ${days} days`, tone: "ok" };
}

export type SprintState = "upcoming" | "active" | "past";

export function sprintState(sprint: Sprint): SprintState {
  const today = startOfToday();
  if (today < parseDay(sprint.start)) return "upcoming";
  if (today > parseDay(sprint.end)) return "past";
  return "active";
}

// ---------- Filtering ----------

export type Scope = "all" | "backlog" | string;

export interface Filters {
  search: string;
  assignee: string;
  label: string;
  priority: Priority | "";
  /** "all", "backlog", or a sprint id. */
  scope: Scope;
}

export const EMPTY_FILTERS: Filters = { search: "", assignee: "", label: "", priority: "", scope: "all" };

export function hasActiveFilters(f: Filters): boolean {
  return Boolean(f.search || f.assignee || f.label || f.priority || f.scope !== "all");
}

export function matchesFilters(task: FullTask, f: Filters): boolean {
  if (f.assignee === "__none") {
    if (task.owner) return false;
  } else if (f.assignee && task.owner !== f.assignee) return false;
  if (f.label && !task.labels.includes(f.label)) return false;
  if (f.priority && task.priority !== f.priority) return false;
  if (f.scope === "backlog" && task.sprintId) return false;
  if (f.scope !== "all" && f.scope !== "backlog" && task.sprintId !== f.scope) return false;
  const q = f.search.trim().toLowerCase();
  if (q) {
    const haystack = [task.title, task.owner, ...task.labels, ...task.subtasks.map((s) => s.text)].join(" ").toLowerCase();
    if (!haystack.includes(q)) return false;
  }
  return true;
}

export function sortByPriority(a: FullTask, b: FullTask): number {
  return a.priority.localeCompare(b.priority) || a.createdAt - b.createdAt;
}

export function totalPoints(tasks: FullTask[]): number {
  return tasks.reduce((sum, t) => sum + (t.points ?? 0), 0);
}
