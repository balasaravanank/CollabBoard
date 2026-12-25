import { parseFlowchart } from "@open-pencil/mermaid";
import type { Flowchart } from "@open-pencil/mermaid";
import type { Diagram, DiagramEdge, DiagramNode, EdgeStroke, FlowDirection } from "./types.ts";
import { sanitizeLabels } from "./stream.ts";

/** Mermaid's markdown labels may carry emphasis; the board draws plain text. */
function plainLabel(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/`(.+?)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function edgeKey(from: string, to: string, label: string | undefined): string {
  return label ? `${from}->${to}:${label}` : `${from}->${to}`;
}

/** Mermaid's flowchart model as the board's own, with no layout applied yet. */
export function toDiagram(flow: Flowchart): Diagram {
  const groupOf = new Map<string, string>();
  for (const subgraph of flow.subgraphs) {
    for (const member of subgraph.members) groupOf.set(member, plainLabel(subgraph.title.text));
  }

  const nodes: DiagramNode[] = flow.nodes.map((node) => ({
    id: node.id,
    label: plainLabel(node.label.text) || node.id,
    shape: node.shape,
    ...(groupOf.has(node.id) ? { group: groupOf.get(node.id) } : {}),
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    ...(node.classes.length > 0 ? { classes: [...node.classes] } : {}),
  }));

  const edges: DiagramEdge[] = flow.edges.map((edge) => ({
    id: edgeKey(edge.from, edge.to, edge.label?.text),
    from: edge.from,
    to: edge.to,
    ...(edge.label?.text ? { label: plainLabel(edge.label.text) } : {}),
    stroke: edge.stroke as EdgeStroke,
    startArrow: edge.startArrow !== "none",
    endArrow: edge.endArrow !== "none",
  }));

  return {
    direction: flow.direction as FlowDirection,
    nodes,
    edges,
    groups: flow.subgraphs.map((s) => plainLabel(s.title.text)),
  };
}

export interface ParseResult {
  diagram: Diagram;
  /** Statements dropped from the end because the grammar could not read them yet. */
  dropped: number;
  /** Mermaid that parsed, so a caller can show or store exactly what was understood. */
  source: string;
  /** False when not even the first statement parsed, so the caller keeps its last good picture. */
  ok: boolean;
}

/**
 * Parse Mermaid as it streams in. A statement that is still half-written makes the whole
 * grammar throw, so drop trailing statements until it parses: the picture then grows line by
 * line instead of appearing all at once at the end.
 */
export function parseStreamingSource(source: string, maxDrops = 12): ParseResult {
  const clean = sanitizeLabels(source);
  const lines = clean.split("\n");
  const header = lines[0];
  const body = lines.slice(1);
  const dropped = new Set<number>();

  for (let attempt = 0; attempt <= Math.min(maxDrops, Math.max(0, body.length - 1)); attempt += 1) {
    const kept = body.filter((_, index) => !dropped.has(index));
    if (kept.length === 0) break;
    const attemptSource = [header, ...kept].join("\n");
    try {
      return { diagram: toDiagram(parseFlowchart(attemptSource)), dropped: dropped.size, source: attemptSource, ok: true };
    } catch (error) {
      // Mermaid names the line it stopped on, so drop that line and keep the rest.
      const message = error instanceof Error ? error.message : String(error);
      const named = /on line (\d+)/.exec(message);
      const namedIndex = named ? Number(named[1]) - 2 : -1;
      if (namedIndex >= 0 && namedIndex < body.length && !dropped.has(namedIndex)) {
        dropped.add(namedIndex);
        continue;
      }
      // No usable line number: drop the last statement, which is the one still arriving.
      let last = body.length - 1;
      while (last >= 0 && dropped.has(last)) last -= 1;
      if (last < 0) break;
      dropped.add(last);
    }
  }
  return { diagram: emptyDiagram(), dropped: dropped.size, source: "", ok: false };
}

/** An empty diagram, for a source that has not produced a statement yet. */
export function emptyDiagram(direction: FlowDirection = "TB"): Diagram {
  return { direction, nodes: [], edges: [], groups: [] };
}
