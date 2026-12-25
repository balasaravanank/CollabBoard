/**
 * One Studio turn: the person's message, the agent's narration, and the artifact it draws.
 *
 * The narration is not decoration: every line is written when the pipeline actually reaches that
 * point, so the thread shows what happened rather than a script.
 */
import type { Room } from "./room";
import { readMode, setMode } from "./room";
import type { Project, ThreadRecord } from "./workspace";
import { addCanvas, addMessage, newId, patchMessage, updateThread, workspace } from "./workspace";
import { runDiagramJob } from "./diagrams";
import { drawThroughService } from "./serviceJob";

export interface TurnOptions {
  author: string;
  endpoint: string;
  maxTokens: number;
  /** Which model is doing the drawing, shown on the artifact. */
  provider?: string;
  model?: string;
  onFirstNodes?: (canvasId: string) => void;
}

export type Effort = "low" | "medium" | "high";

export const EFFORT_TOKENS: Record<Effort, number> = { low: 200, medium: 260, high: 320 };

function addStep(room: Room, messageId: string, label: string, detail?: string): void {
  const message = workspace(room.doc).messages.get(messageId);
  if (!message) return;
  const steps = [...(message.steps ?? []), { id: newId("s"), label, ...(detail ? { detail } : {}) }];
  patchMessage(room, messageId, { steps });
}

/** A short, readable canvas name from the idea: its first few words, without the verb. */
export function canvasName(text: string): string {
  const words = text
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  while (words.length > 0 && /^(draw|show|make|design|sketch|create|build|map|plot)$/i.test(words[0])) words.shift();
  while (words.length > 0 && /^(the|a|an|how|our|my)$/i.test(words[0])) words.shift();
  const kept = words.slice(0, 3);
  while (kept.length > 1 && /^(for|to|of|in|on|with|and|or|at|by)$/i.test(kept[kept.length - 1])) kept.pop();
  return kept.join(" ") || "studio board";
}

function canvasFor(room: Room, thread: ThreadRecord, project: Project, text: string): string {
  if (thread.canvasId) return thread.canvasId;
  const canvas = addCanvas(room, project.id, "Canvases", canvasName(text));
  updateThread(room, thread.id, { canvasId: canvas.id });
  return canvas.id;
}

/** The person's turn: a bubble, then the agent's answer. */
export function postUserMessage(room: Room, thread: ThreadRecord, text: string): void {
  // Sending in a Studio thread is the choice that turns Studio on for the room.
  if (readMode(room) !== "studio") setMode(room, "studio");
  addMessage(room, {
    id: newId("m"),
    threadId: thread.id,
    role: "user",
    text,
    at: Date.now(),
  });
  const fresh = thread.title === "" || thread.title === "New conversation";
  updateThread(room, thread.id, { title: fresh ? text.slice(0, 80) : thread.title });
}

/** Ask-first: the agent says what it would draw and waits for a yes. */
export function askBeforeDrawing(room: Room, thread: ThreadRecord, text: string): string {
  const messageId = newId("m");
  addMessage(room, {
    id: messageId,
    threadId: thread.id,
    role: "agent",
    text: `I will draw this as a flowchart on the board: “${text.trim()}”. Say the word and I will draw it.`,
    at: Date.now(),
    steps: [],
    awaitingApproval: true,
  });
  return messageId;
}

/** Run the diagram for one agent message and keep that message's narration up to date. */
export async function drawForMessage(
  room: Room,
  thread: ThreadRecord,
  project: Project,
  text: string,
  messageId: string,
  options: TurnOptions,
): Promise<void> {
  const canvasId = canvasFor(room, thread, project, text);
  const startedAt = Date.now();
  const provider = options.provider ?? "Local";
  const model = options.model ?? "Qwen3 4B";

  const markDrawing = () => {
    patchMessage(room, messageId, {
      artifact: {
        canvasId,
        name: workspace(room.doc).canvases.get(canvasId)?.name ?? canvasName(text),
        status: "drawing",
        nodes: 0,
        edges: 0,
        provider,
        model,
      },
    });
    options.onFirstNodes?.(canvasId);
  };

  const finish = (nodes: number, edges: number, error?: string) => {
    patchMessage(room, messageId, {
      artifact: {
        canvasId,
        name: workspace(room.doc).canvases.get(canvasId)?.name ?? canvasName(text),
        status: error ? "failed" : "ready",
        nodes,
        edges,
        provider,
        model,
      },
      ...(error ? { error } : {}),
    });
    updateThread(room, thread.id, {
      canvasId,
      summary: error
        ? error.slice(0, 120)
        : `${nodes} nodes, ${edges} edges in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
      updatedAt: Date.now(),
    });
    addStep(room, messageId, "Finished", `${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
  };

  patchMessage(room, messageId, { awaitingApproval: false, error: undefined });
  addStep(room, messageId, "Read the idea");

  // The room service runs the job when there is one: it survives this tab closing.
  const viaService = await drawThroughService(room, {
    canvasId,
    prompt: text,
    by: options.author,
    maxTokens: options.maxTokens,
    ...(options.provider ? { provider: options.provider } : {}),
    ...(options.model ? { model: options.model } : {}),
    onStep: (label, detail) => addStep(room, messageId, label, detail),
    onFirstNodes: markDrawing,
  });

  if (viaService.reached) {
    finish(viaService.nodes, viaService.edges, viaService.error);
    return;
  }

  // No service: draw in this page, and say so rather than pretending nothing changed.
  addStep(room, messageId, "No room service here", "drawing in this browser");
  addStep(room, messageId, "Asked the local model");
  const result = await runDiagramJob(room, {
    idea: text,
    author: options.author,
    endpoint: options.endpoint,
    maxTokens: options.maxTokens,
    diagramId: canvasId,
    onStep: (step) => addStep(room, messageId, step.label, step.detail),
    onFirstNodes: () => markDrawing(),
  });

  let edges = 0;
  room.diagramEdges.forEach((edge) => {
    if (edge.diagramId === canvasId) edges += 1;
  });
  finish(result.nodes, edges, result.error);
}
