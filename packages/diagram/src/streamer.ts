/**
 * The streaming pipeline: model text in, a live diagram in the room.
 *
 * Chunks arrive far faster than a layout pass is worth doing, so updates are coalesced: one
 * parse and one layout at a time, and a chunk that lands mid-layout schedules exactly one more
 * pass. The room therefore grows a statement at a time without the browser ever queueing work.
 */
import * as Y from "yjs";
import type { Diagram } from "./types.ts";
import { extractMermaid } from "./stream.ts";
import { parseStreamingSource } from "./parse.ts";
import { layoutDiagram } from "./layout.ts";
import { applyDiagram, diagramMaps, type ApplyResult, type DiagramJobRecord, type JobStatus } from "./records.ts";

export interface StreamerOptions {
  diagramId: string;
  prompt: string;
  by?: string;
  model?: string;
  /** Shortest gap between two layout passes, in ms. */
  minInterval?: number;
  origin?: unknown;
  /** Called when a pass throws, so the UI can say something went wrong without stopping. */
  onError?: (error: Error) => void;
  /** Called after every applied pass, for tests and for UI status. */
  onPass?: (info: { diagram: Diagram; nodes: number; edges: number; result: ApplyResult }) => void;
}

export class DiagramStreamer {
  private readonly doc: Y.Doc;
  private readonly options: Required<Pick<StreamerOptions, "diagramId" | "prompt" | "minInterval">> & StreamerOptions;
  private buffer = "";
  private lastRun = 0;
  private lastParsed = "";
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private passes = 0;
  private settle: Promise<void> = Promise.resolve();

  constructor(doc: Y.Doc, options: StreamerOptions) {
    this.doc = doc;
    this.options = { minInterval: 90, ...options };
    this.writeJob({
      id: options.diagramId,
      prompt: options.prompt,
      status: "running",
      mermaid: "",
      startedAt: Date.now(),
      ...(options.by ? { by: options.by } : {}),
      ...(options.model ? { model: options.model } : {}),
    });
  }

  /** Feed model output. Safe to call with any chunk size, including single tokens. */
  push(chunk: string): void {
    if (this.stopped) return;
    this.buffer += chunk;
    this.writeJob({ ...this.job(), mermaid: this.buffer });
    this.schedule(false);
  }

  /** The stream ended: one last pass, then clear anything the final source no longer has. */
  finish(status: JobStatus = "done", error?: string): void {
    if (this.stopped) return;
    this.stopped = true;
    this.buffer = this.buffer.trimEnd();
    this.settle = this.settle.then(() => this.doPass(true)).then(() => {
      this.writeJob({
        ...this.job(),
        status,
        mermaid: this.buffer,
        endedAt: Date.now(),
        ...(error ? { error } : {}),
      });
    });
  }

  /** Resolves once the final pass has been written, so a caller can await the finished board. */
  get done(): Promise<void> {
    return this.settle;
  }

  /** The stream failed: keep the picture built so far and record why. */
  fail(message: string): void {
    this.finish("failed", message);
  }

  get passCount(): number {
    return this.passes;
  }

  private job(): DiagramJobRecord {
    const existing = diagramMaps(this.doc).jobs.get(this.options.diagramId);
    if (existing) return existing;
    return {
      id: this.options.diagramId,
      prompt: this.options.prompt,
      status: "running",
      mermaid: this.buffer,
      startedAt: Date.now(),
    };
  }

  private writeJob(record: DiagramJobRecord): void {
    diagramMaps(this.doc).jobs.set(this.options.diagramId, record);
  }

  private schedule(final: boolean): void {
    if (final) {
      if (this.timer !== null) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      this.settle = this.settle.then(() => this.doPass(true));
      return;
    }
    if (this.timer !== null) return;
    const wait = Math.max(0, this.options.minInterval - (Date.now() - this.lastRun));
    this.timer = setTimeout(() => {
      this.timer = null;
      this.settle = this.settle.then(() => this.doPass(false));
    }, wait);
  }

  /** One parse, layout and write. Passes are chained, so two never interleave. */
  private async doPass(final: boolean): Promise<void> {
    if (this.passes > 0 && this.buffer === this.lastParsed && !final) return;
    this.lastRun = Date.now();
    try {
      const extracted = extractMermaid(this.buffer, final);
      if (!extracted.source) return;
      const parsed = parseStreamingSource(extracted.source);
      if (!parsed.ok) return;
      const laid = await layoutDiagram(parsed.diagram);
      const result = applyDiagram(this.doc, this.options.diagramId, laid, {
        final,
        origin: this.options.origin,
      });
      this.passes += 1;
      this.lastParsed = this.buffer;
      this.options.onPass?.({ diagram: laid, nodes: laid.nodes.length, edges: laid.edges.length, result });
    } catch (error) {
      // A bad chunk must not break the stream; the next one re-parses the whole buffer.
      this.options.onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  }
}
