/**
 * Diagram state for the interface: what is in the room, and running a diagram job.
 */
import { useEffect, useState } from "react";
import {
  DiagramStreamer,
  streamDiagram,
  type DiagramEdgeRecord,
  type DiagramJobRecord,
  type DiagramNodeRecord,
} from "@collabboard/diagram";
import type { Room } from "./room";
import { STUDIO_ORIGIN } from "./room";
import type { DiagramGroup } from "./diagramDraw";


/** Every diagram in the room, grouped and in creation order. */
export function readGroups(room: Room): DiagramGroup[] {
  const nodes = new Map<string, DiagramNodeRecord[]>();
  room.diagramNodes.forEach((record) => {
    const list = nodes.get(record.diagramId);
    if (list) list.push(record);
    else nodes.set(record.diagramId, [record]);
  });
  const edges = new Map<string, DiagramEdgeRecord[]>();
  room.diagramEdges.forEach((record) => {
    const list = edges.get(record.diagramId);
    if (list) list.push(record);
    else edges.set(record.diagramId, [record]);
  });
  const groups: DiagramGroup[] = [];
  nodes.forEach((list, id) => {
    list.sort((a, b) => a.y - b.y || a.x - b.x);
    groups.push({ id, nodes: list, edges: edges.get(id) ?? [] });
  });
  groups.sort((a, b) => a.id.localeCompare(b.id));
  return groups;
}

/** Live diagrams for drawing. */
export function useDiagrams(room: Room): DiagramGroup[] {
  const [groups, setGroups] = useState<DiagramGroup[]>([]);
  useEffect(() => {
    const read = () => setGroups(readGroups(room));
    room.diagramNodes.observeDeep(read);
    room.diagramEdges.observeDeep(read);
    read();
    return () => {
      room.diagramNodes.unobserveDeep(read);
      room.diagramEdges.unobserveDeep(read);
    };
  }, [room]);
  return groups;
}

/** Jobs, newest first, for the studio panel. */
export function useJobs(room: Room): DiagramJobRecord[] {
  const [jobs, setJobs] = useState<DiagramJobRecord[]>([]);
  useEffect(() => {
    const read = () => {
      const list: DiagramJobRecord[] = [];
      room.diagramJobs.forEach((record) => list.push(record));
      list.sort((a, b) => b.startedAt - a.startedAt);
      setJobs(list);
    };
    room.diagramJobs.observeDeep(read);
    read();
    return () => room.diagramJobs.unobserveDeep(read);
  }, [room]);
  return jobs;
}

export interface RunOptions {
  idea: string;
  author: string;
  endpoint: string;
  signal?: AbortSignal;
  /** Cap on the model's answer, in tokens. */
  maxTokens?: number;
  /** Which diagram id to write into; the board canvas the thread belongs to. */
  diagramId?: string;
  /** Narrated progress, one line per real step. */
  onStep?: (step: { label: string; detail?: string }) => void;
  /** Called after the first pass that put a node on the board. */
  onFirstNodes?: (diagramId: string) => void;
}

export interface RunResult {
  diagramId: string;
  error?: string;
  elapsedMs: number;
  nodes: number;
}

function newDiagramId(): string {
  return `d${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

/**
 * Ask the model for a diagram and stream it into the room. Everyone in the room sees the nodes
 * arrive, because they arrive as shared records rather than as a picture.
 */
export async function runDiagramJob(room: Room, options: RunOptions): Promise<RunResult> {
  const diagramId = options.diagramId ?? newDiagramId();
  const startedAt = Date.now();
  let announced = false;
  let laidOut = false;

  const streamer = new DiagramStreamer(room.doc, {
    diagramId,
    prompt: options.idea,
    by: options.author,
    origin: STUDIO_ORIGIN,
    onPass: ({ nodes, edges }) => {
      if (!announced && nodes > 0) {
        announced = true;
        options.onStep?.({ label: "Parsed the Mermaid", detail: `${nodes} nodes` });
        options.onFirstNodes?.(diagramId);
      }
      if (nodes > 0 && edges > 0 && !laidOut) {
        laidOut = true;
        options.onStep?.({ label: "Laid it out", detail: `${nodes} nodes, ${edges} edges` });
      }
    },
  });

  let error: string | undefined;
  options.onStep?.({ label: "Asked the local model" });
  try {
    for await (const chunk of streamDiagram({
      idea: options.idea,
      endpoint: options.endpoint,
      signal: options.signal,
      maxTokens: options.maxTokens,
    })) {
      streamer.push(chunk);
    }
    streamer.finish();
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : String(failure);
    error = message;
    streamer.fail(message);
  }
  await streamer.done;

  let nodes = 0;
  room.diagramNodes.forEach((record) => {
    if (record.diagramId === diagramId) nodes += 1;
  });
  return { diagramId, error, elapsedMs: Date.now() - startedAt, nodes };
}
