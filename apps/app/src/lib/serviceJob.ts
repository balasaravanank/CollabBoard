/**
 * Drawing through the room service.
 *
 * The job is started on the service, which calls the model and the board service and writes the
 * records into the room document. The page only watches: closing the tab no longer kills a draw,
 * and the browser never runs ELK. When the service is not there, the caller falls back to drawing
 * in the page, and the thread says which happened.
 */
import type { Room } from "./room";
import { roomServiceHttpUrl } from "./room";
import { ownerHeaders } from "./owner";

export interface ServiceJobOptions {
  canvasId: string;
  prompt: string;
  by: string;
  maxTokens: number;
  provider?: string;
  model?: string;
  onStep: (label: string, detail?: string) => void;
  onFirstNodes?: () => void;
  signal?: AbortSignal;
}

export interface ServiceJobResult {
  nodes: number;
  edges: number;
  error?: string;
  provider?: string;
  model?: string;
  /** False when the room service could not be reached at all, so the caller should draw locally. */
  reached: boolean;
}

interface SseEvent {
  event: string;
  data: string;
}

function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
  const events: SseEvent[] = [];
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  for (const part of parts) {
    let event = "message";
    let data = "";
    for (const line of part.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data += line.slice(5).trim();
    }
    if (data) events.push({ event, data });
  }
  return { events, rest };
}

/** Start a job on the room service and wait for it, narrating as it goes. */
export async function drawThroughService(room: Room, options: ServiceJobOptions): Promise<ServiceJobResult> {
  const base = roomServiceHttpUrl();
  if (!base) return { nodes: 0, edges: 0, reached: false };

  let start: Response;
  try {
    start = await fetch(`${base}/rooms/${room.id}/jobs`, {
      method: "POST",
      headers: { ...ownerHeaders(), "content-type": "application/json" },
      signal: options.signal,
      body: JSON.stringify({
        canvasId: options.canvasId,
        prompt: options.prompt,
        by: options.by,
        maxTokens: options.maxTokens,
        ...(options.provider ? { provider: options.provider } : {}),
        ...(options.model ? { model: options.model } : {}),
      }),
    });
  } catch {
    return { nodes: 0, edges: 0, reached: false };
  }

  if (!start.ok) {
    const detail = await start.text().catch(() => "");
    if (start.status === 404) return { nodes: 0, edges: 0, reached: false };
    return {
      nodes: 0,
      edges: 0,
      reached: true,
      error: `The room service refused the job (${start.status}). ${detail.slice(0, 160)}`.trim(),
    };
  }

  const { jobId } = (await start.json()) as { jobId: string };
  options.onStep("Sent the job to the room service");

  let stream: Response;
  try {
    stream = await fetch(`${base}/rooms/${room.id}/jobs/${jobId}`, { signal: options.signal, headers: ownerHeaders() });
  } catch {
    return { nodes: 0, edges: 0, reached: true, error: "The room service stopped answering while the job was running." };
  }
  if (!stream.ok || !stream.body) {
    return { nodes: 0, edges: 0, reached: true, error: `The job stream answered ${stream.status}.` };
  }

  const reader = stream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let nodes = 0;
  let edges = 0;
  let provider = options.provider;
  let model = options.model;
  let error: string | undefined;
  let firstNodes = false;

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parsed = parseSse(buffer);
    buffer = parsed.rest;
    for (const item of parsed.events) {
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(item.data) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (item.event === "step") {
        const label = typeof payload.label === "string" ? payload.label : "Working";
        const detail = typeof payload.detail === "string" ? payload.detail : undefined;
        options.onStep(label, detail);
        if (label === "Laid it out" && !firstNodes) {
          firstNodes = true;
          options.onFirstNodes?.();
        }
      } else if (item.event === "done") {
        nodes = Number(payload.nodes ?? 0);
        edges = Number(payload.edges ?? 0);
        provider = typeof payload.provider === "string" ? payload.provider : provider;
        model = typeof payload.model === "string" ? payload.model : model;
      } else if (item.event === "error") {
        error = typeof payload.message === "string" ? payload.message : "The job failed.";
      }
    }
  }

  return {
    nodes,
    edges,
    ...(error ? { error } : {}),
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    reached: true,
  };
}
