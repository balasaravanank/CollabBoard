/**
 * Diagram records inside the Yjs room.
 *
 * A diagram is a set of node records and a set of edge records, each in its own shared map and
 * keyed by its own id. Two people can then touch two different nodes at the same time and both
 * edits survive, and an agent rewriting a label does not move a node a person has dragged.
 */
import * as Y from "yjs";
import type { Diagram, DiagramEdge } from "./types.ts";

export interface DiagramNodeRecord {
  id: string;
  diagramId: string;
  label: string;
  shape: string;
  x: number;
  y: number;
  w: number;
  h: number;
  group?: string;
  /** Set once a person drags the node, so a later layout leaves it alone. */
  moved?: boolean;
  updatedAt: number;
}

export interface DiagramEdgeRecord {
  id: string;
  diagramId: string;
  from: string;
  to: string;
  label?: string;
  stroke: string;
  startArrow: boolean;
  endArrow: boolean;
}

export type JobStatus = "queued" | "running" | "done" | "failed";

export interface DiagramJobRecord {
  id: string;
  prompt: string;
  status: JobStatus;
  /** Mermaid as it has arrived so far. Kept so the source is visible and re-parsable. */
  mermaid: string;
  error?: string;
  model?: string;
  /** Who asked, so the board can say whose idea this is. */
  by?: string;
  startedAt: number;
  endedAt?: number;
}

export function nodeKey(diagramId: string, nodeId: string): string {
  return `${diagramId}/${nodeId}`;
}

export function diagramMaps(doc: Y.Doc): {
  nodes: Y.Map<DiagramNodeRecord>;
  edges: Y.Map<DiagramEdgeRecord>;
  jobs: Y.Map<DiagramJobRecord>;
} {
  return {
    nodes: doc.getMap<DiagramNodeRecord>("diagramNodes"),
    edges: doc.getMap<DiagramEdgeRecord>("diagramEdges"),
    jobs: doc.getMap<DiagramJobRecord>("diagramJobs"),
  };
}

export interface ApplyResult {
  addedNodes: number;
  updatedNodes: number;
  removedNodes: number;
  addedEdges: number;
  updatedEdges: number;
  removedEdges: number;
}

/**
 * Write a laid-out diagram into the room. Existing nodes keep the position a person gave them;
 * everything else takes the fresh layout. Stale records are only cleared when `final`, so a
 * half-parsed stream never makes nodes blink out.
 */
export function applyDiagram(
  doc: Y.Doc,
  diagramId: string,
  diagram: Diagram,
  options: { final?: boolean; origin?: unknown; now?: number } = {},
): ApplyResult {
  const { final = false, origin, now = Date.now() } = options;
  const { nodes, edges } = diagramMaps(doc);
  const result: ApplyResult = {
    addedNodes: 0,
    updatedNodes: 0,
    removedNodes: 0,
    addedEdges: 0,
    updatedEdges: 0,
    removedEdges: 0,
  };

  const seenNodes = new Set<string>();
  const seenEdges = new Set<string>();

  doc.transact(() => {
    for (const node of diagram.nodes) {
      const key = nodeKey(diagramId, node.id);
      seenNodes.add(key);
      const existing = nodes.get(key);
      if (!existing) {
        nodes.set(key, {
          id: node.id,
          diagramId,
          label: node.label,
          shape: node.shape,
          x: node.x,
          y: node.y,
          w: node.w,
          h: node.h,
          ...(node.group ? { group: node.group } : {}),
          updatedAt: now,
        });
        result.addedNodes += 1;
        continue;
      }
      const moved = existing.moved === true;
      const next: DiagramNodeRecord = {
        ...existing,
        label: node.label,
        shape: node.shape,
        w: node.w,
        h: node.h,
        x: moved ? existing.x : node.x,
        y: moved ? existing.y : node.y,
        ...(node.group ? { group: node.group } : {}),
        updatedAt: now,
      };
      if (
        next.label !== existing.label ||
        next.shape !== existing.shape ||
        next.x !== existing.x ||
        next.y !== existing.y ||
        next.w !== existing.w ||
        next.h !== existing.h
      ) {
        nodes.set(key, next);
        result.updatedNodes += 1;
      }
    }

    for (const edge of diagram.edges) {
      const key = nodeKey(diagramId, edge.id);
      seenEdges.add(key);
      const existing = edges.get(key);
      if (!existing) {
        edges.set(key, {
          id: edge.id,
          diagramId,
          from: edge.from,
          to: edge.to,
          ...(edge.label ? { label: edge.label } : {}),
          stroke: edge.stroke,
          startArrow: edge.startArrow,
          endArrow: edge.endArrow,
        });
        result.addedEdges += 1;
        continue;
      }
      if (
        existing.label !== edge.label ||
        existing.stroke !== edge.stroke ||
        existing.startArrow !== edge.startArrow ||
        existing.endArrow !== edge.endArrow
      ) {
        edges.set(key, {
          ...existing,
          ...(edge.label ? { label: edge.label } : {}),
          stroke: edge.stroke,
          startArrow: edge.startArrow,
          endArrow: edge.endArrow,
        });
        result.updatedEdges += 1;
      }
    }

    if (final) {
      nodes.forEach((record, key) => {
        if (record.diagramId === diagramId && !seenNodes.has(key)) {
          nodes.delete(key);
          result.removedNodes += 1;
        }
      });
      edges.forEach((record, key) => {
        if (record.diagramId === diagramId && !seenEdges.has(key)) {
          edges.delete(key);
          result.removedEdges += 1;
        }
      });
    }
  }, origin);

  return result;
}

/** Move one node, marking it as a person's own placement. */
export function moveNode(doc: Y.Doc, diagramId: string, nodeId: string, x: number, y: number, origin?: unknown): void {
  const { nodes } = diagramMaps(doc);
  const key = nodeKey(diagramId, nodeId);
  const existing = nodes.get(key);
  if (!existing) return;
  doc.transact(() => {
    nodes.set(key, { ...existing, x, y, moved: true, updatedAt: Date.now() });
  }, origin);
}

/** The records of one diagram, laid out for drawing or layout. */
export function readDiagram(doc: Y.Doc, diagramId: string): { diagram: Diagram; nodes: DiagramNodeRecord[] } {
  const { nodes, edges } = diagramMaps(doc);
  const nodeRecords: DiagramNodeRecord[] = [];
  nodes.forEach((record) => {
    if (record.diagramId === diagramId) nodeRecords.push(record);
  });
  nodeRecords.sort((a, b) => a.y - b.y || a.x - b.x);

  const edgeRecords: DiagramEdgeRecord[] = [];
  edges.forEach((record) => {
    if (record.diagramId === diagramId) edgeRecords.push(record);
  });

  const diagram: Diagram = {
    direction: "TB",
    nodes: nodeRecords.map((record) => ({
      id: record.id,
      label: record.label,
      shape: record.shape,
      x: record.x,
      y: record.y,
      w: record.w,
      h: record.h,
      ...(record.group ? { group: record.group } : {}),
    })),
    edges: edgeRecords.map((record) => ({
      id: record.id,
      from: record.from,
      to: record.to,
      ...(record.label ? { label: record.label } : {}),
      stroke: record.stroke as DiagramEdge["stroke"],
      startArrow: record.startArrow,
      endArrow: record.endArrow,
    })),
    groups: [],
  };
  return { diagram, nodes: nodeRecords };
}
