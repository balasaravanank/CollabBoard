/**
 * The workspace: projects, their canvases, and the Studio conversations inside them.
 *
 * All of it lives in the room's Yjs document, so a project tree and a conversation are shared
 * the moment a second person opens the same link, and survive a reload from IndexedDB. The
 * room service will hold the same document later, which is why nothing here reaches for a server.
 */
import { useEffect, useState } from "react";
import type * as Y from "yjs";
import type { Room } from "./room";

export interface Project {
  id: string;
  name: string;
  initial: string;
  tone: "violet" | "amber" | "green" | "blue";
  branch: string;
  order: number;
  createdAt: number;
}

export type CanvasKind = "board";

export interface CanvasRecord {
  id: string;
  projectId: string;
  /** The tree group it sits under, such as "Canvases" or "Design system". */
  group: string;
  name: string;
  kind: CanvasKind;
  createdAt: number;
}

export interface ThreadStep {
  id: string;
  label: string;
  /** A quieter trailing note, such as the file it touched. */
  detail?: string;
}

export interface ThreadArtifact {
  canvasId: string;
  name: string;
  status: "drawing" | "ready" | "failed";
  nodes: number;
  edges: number;
  /** Which model drew it, so the thread is honest about what produced the picture. */
  provider?: string;
  model?: string;
}

export interface ThreadMessage {
  id: string;
  threadId: string;
  role: "user" | "agent";
  text: string;
  at: number;
  steps?: ThreadStep[];
  artifact?: ThreadArtifact;
  error?: string;
  /** Ask-first: the agent has said what it would do and is waiting for a yes. */
  awaitingApproval?: boolean;
}

export interface ThreadRecord {
  id: string;
  projectId: string;
  title: string;
  summary: string;
  canvasId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface Workspace {
  projects: Y.Map<Project>;
  canvases: Y.Map<CanvasRecord>;
  threads: Y.Map<ThreadRecord>;
  messages: Y.Map<ThreadMessage>;
}

export function workspace(doc: Y.Doc): Workspace {
  return {
    projects: doc.getMap<Project>("projects"),
    canvases: doc.getMap<CanvasRecord>("canvases"),
    threads: doc.getMap<ThreadRecord>("threads"),
    messages: doc.getMap<ThreadMessage>("messages"),
  };
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`;
}

/**
 * A first project so the tree is not an empty box on the very first open. Fixed ids mean two
 * people opening the same room write the same two records, which Yjs merges rather than doubles.
 */
export function seedWorkspace(room: Room, names?: { project?: string; canvas?: string }): void {
  const space = workspace(room.doc);
  if (space.projects.size > 0) return;
  const now = Date.now();
  if (names) {
    // A canvas that belongs to a workspace opens on its board, so the room holds exactly one project
    // and one canvas, named after the record the server keeps.
    const project = names.project ?? "Canvas";
    room.doc.transact(() => {
      space.projects.set("p-canvas", { id: "p-canvas", name: project, initial: project.slice(0, 1).toUpperCase() || "C", tone: "violet", branch: "main", order: 0, createdAt: now });
      space.canvases.set("c-board", { id: "c-board", projectId: "p-canvas", group: "Canvases", name: names.canvas ?? project, kind: "board", createdAt: now });
    });
    return;
  }
  room.doc.transact(() => {
    space.projects.set("p-harbor", {
      id: "p-harbor",
      name: "harbor",
      initial: "H",
      tone: "violet",
      branch: "main",
      order: 0,
      createdAt: now,
    });
    space.canvases.set("c-app", {
      id: "c-app",
      projectId: "p-harbor",
      group: "Canvases",
      name: "app",
      kind: "board",
      createdAt: now,
    });
    space.canvases.set("c-flows", {
      id: "c-flows",
      projectId: "p-harbor",
      group: "Canvases",
      name: "flows",
      kind: "board",
      createdAt: now,
    });
  }, "collabboard-seed");
}

function useMap<T>(map: Y.Map<T>, sort?: (a: T, b: T) => number): T[] {
  const [items, setItems] = useState<T[]>(() => Array.from(map.values()));
  useEffect(() => {
    const read = () => {
      const next = Array.from(map.values());
      if (sort) next.sort(sort);
      setItems(next);
    };
    map.observe(read);
    read();
    return () => map.unobserve(read);
  }, [map, sort]);
  return items;
}

const byOrder = (a: Project, b: Project) => a.order - b.order || a.createdAt - b.createdAt;
const byCreated = (a: CanvasRecord, b: CanvasRecord) => a.createdAt - b.createdAt;
const byRecent = (a: ThreadRecord, b: ThreadRecord) => b.updatedAt - a.updatedAt;

export function useProjects(room: Room): Project[] {
  return useMap(workspace(room.doc).projects, byOrder);
}

export function useCanvases(room: Room): CanvasRecord[] {
  return useMap(workspace(room.doc).canvases, byCreated);
}

export function useThreads(room: Room): ThreadRecord[] {
  return useMap(workspace(room.doc).threads, byRecent);
}

/** Every message in the room, grouped by thread. Home needs the state of each thread at once. */
export function useAllMessages(room: Room): Map<string, ThreadMessage[]> {
  const [value, setValue] = useState(() => groupByThread(workspace(room.doc).messages));
  useEffect(() => {
    const map = workspace(room.doc).messages;
    const read = () => setValue(groupByThread(map));
    read();
    map.observe(read);
    return () => map.unobserve(read);
  }, [room]);
  return value;
}

function groupByThread(map: Y.Map<ThreadMessage>): Map<string, ThreadMessage[]> {
  const grouped = new Map<string, ThreadMessage[]>();
  map.forEach((message) => {
    const list = grouped.get(message.threadId) ?? [];
    list.push(message);
    grouped.set(message.threadId, list);
  });
  for (const list of grouped.values()) list.sort((a, b) => a.at - b.at);
  return grouped;
}

export function useMessages(room: Room, threadId: string | null): ThreadMessage[] {
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  useEffect(() => {
    const map = workspace(room.doc).messages;
    const read = () => {
      const next: ThreadMessage[] = [];
      map.forEach((message) => {
        if (message.threadId === threadId) next.push(message);
      });
      next.sort((a, b) => a.at - b.at);
      setMessages(next);
    };
    map.observe(read);
    read();
    return () => map.unobserve(read);
  }, [room, threadId]);
  return messages;
}

export function createThread(room: Room, projectId: string, title: string): ThreadRecord {
  const thread: ThreadRecord = {
    id: newId("t"),
    projectId,
    title: title.slice(0, 80),
    summary: "",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  workspace(room.doc).threads.set(thread.id, thread);
  return thread;
}

export function updateThread(room: Room, threadId: string, patch: Partial<ThreadRecord>): void {
  const threads = workspace(room.doc).threads;
  const existing = threads.get(threadId);
  if (!existing) return;
  threads.set(threadId, { ...existing, ...patch, updatedAt: Date.now() });
}

export function addMessage(room: Room, message: ThreadMessage): void {
  workspace(room.doc).messages.set(message.id, message);
}

export function patchMessage(room: Room, messageId: string, patch: Partial<ThreadMessage>): void {
  const messages = workspace(room.doc).messages;
  const existing = messages.get(messageId);
  if (!existing) return;
  messages.set(messageId, { ...existing, ...patch });
}

export function addCanvas(room: Room, projectId: string, group: string, name: string): CanvasRecord {
  const canvas: CanvasRecord = {
    id: newId("c"),
    projectId,
    group,
    name,
    kind: "board",
    createdAt: Date.now(),
  };
  workspace(room.doc).canvases.set(canvas.id, canvas);
  return canvas;
}

/** Rename, move or regroup a canvas. One write, so peers see it as one change. */
export function updateCanvas(room: Room, id: string, patch: Partial<Pick<CanvasRecord, "name" | "projectId" | "group">>): void {
  const canvases = workspace(room.doc).canvases;
  const current = canvases.get(id);
  if (!current) return;
  canvases.set(id, { ...current, ...patch });
}

export function removeCanvas(room: Room, id: string): void {
  workspace(room.doc).canvases.delete(id);
}

export function updateProject(room: Room, id: string, patch: Partial<Pick<Project, "name" | "initial" | "branch">>): void {
  const projects = workspace(room.doc).projects;
  const current = projects.get(id);
  if (!current) return;
  projects.set(id, { ...current, ...patch });
}

/** Removing a project takes its canvases and conversations with it, which is why the tree asks first. */
export function removeProject(room: Room, id: string): void {
  const space = workspace(room.doc);
  space.projects.delete(id);
  for (const [canvasId, canvas] of [...space.canvases]) if (canvas.projectId === id) space.canvases.delete(canvasId);
  for (const [threadId, thread] of [...space.threads]) if (thread.projectId === id) space.threads.delete(threadId);
}

export function addProject(room: Room, name: string): Project {
  const projects = workspace(room.doc).projects;
  const project: Project = {
    id: newId("p"),
    name,
    initial: name.trim().slice(0, 1).toUpperCase() || "P",
    tone: "violet",
    branch: "main",
    order: projects.size,
    createdAt: Date.now(),
  };
  projects.set(project.id, project);
  return project;
}

/** How many diagrams a canvas holds, for the count beside its name in the tree. */
export function diagramCount(room: Room, canvasId: string): number {
  let count = 0;
  room.diagramNodes.forEach((node) => {
    if (node.diagramId === canvasId) count += 1;
  });
  return count;
}
