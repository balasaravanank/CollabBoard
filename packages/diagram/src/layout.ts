/**
 * Placement for a parsed flowchart, with ELK's layered algorithm (the same arrangement
 * OpenPencil uses). Nodes keep a size measured from their label; ELK decides where they sit.
 */
import type { Diagram, DiagramNode, FlowDirection } from "./types.ts";

/**
 * ELK is about a megabyte of JavaScript and is only needed once a diagram has a node, so it is
 * loaded on first use instead of on first paint.
 */
interface ElkLayout {
  layout: (graph: unknown) => Promise<unknown>;
}

let elkInstance: Promise<ElkLayout> | null = null;

function elk(): Promise<ElkLayout> {
  if (!elkInstance) {
    elkInstance = import("elkjs/lib/elk.bundled.js").then((module) => {
      const Constructor = module.default as unknown as new () => ElkLayout;
      return new Constructor();
    });
  }
  return elkInstance;
}

/** Type sizing, in board world units, before any zoom. */
export const NODE_FONT_SIZE = 13;
export const NODE_LINE_HEIGHT = 18;
export const NODE_PADDING_X = 14;
export const NODE_PADDING_Y = 11;
export const NODE_MIN_WIDTH = 92;
export const NODE_MAX_TEXT_WIDTH = 176;

/** A rough advance width for a proportional UI face; the board draws at the same size. */
export function textWidth(text: string, fontSize = NODE_FONT_SIZE): number {
  let width = 0;
  for (const char of text) {
    if (/[iljtfr.,:;'!|]/.test(char)) width += 0.32;
    else if (/[A-Z]/.test(char)) width += 0.66;
    else if (/[mwMW]/.test(char)) width += 0.86;
    else if (char === " ") width += 0.3;
    else width += 0.55;
  }
  return width * fontSize;
}

/** Break a label into lines that fit the node's text box. */
export function wrapLabel(label: string, maxWidth = NODE_MAX_TEXT_WIDTH): string[] {
  const words = label.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next) <= maxWidth || line === "") {
      line = next;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

export function measureNode(node: DiagramNode): { w: number; h: number; lines: string[] } {
  const lines = wrapLabel(node.label);
  const widest = Math.max(...lines.map((line) => textWidth(line)));
  const w = Math.max(NODE_MIN_WIDTH, Math.ceil(widest + NODE_PADDING_X * 2));
  const h = Math.ceil(lines.length * NODE_LINE_HEIGHT + NODE_PADDING_Y * 2);
  return { w, h, lines };
}

const ELK_DIRECTION: Record<FlowDirection, string> = {
  TB: "DOWN",
  BT: "UP",
  LR: "RIGHT",
  RL: "LEFT",
};

export interface LayoutOptions {
  /** Space between two nodes in the same layer. */
  nodeGap?: number;
  /** Space between layers. */
  layerGap?: number;
  /** Keep these nodes where they are instead of letting ELK place them. */
  keep?: (node: DiagramNode) => boolean;
}

interface ElkNode {
  id: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

interface ElkResult {
  children?: ElkNode[];
}

/**
 * Lay a diagram out. Nodes already placed by a person (`keep`) stay put, so a later pass over
 * the same diagram does not drag someone's work back into ELK's arrangement.
 */
export async function layoutDiagram(diagram: Diagram, options: LayoutOptions = {}): Promise<Diagram> {
  const { nodeGap = 32, layerGap = 56, keep } = options;
  if (diagram.nodes.length === 0) return { ...diagram, nodes: [] };

  const sized = diagram.nodes.map((node) => {
    const { w, h } = measureNode(node);
    return { ...node, w, h };
  });

  const graph = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": ELK_DIRECTION[diagram.direction] ?? "DOWN",
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
      "elk.layered.spacing.nodeNodeBetweenLayers": String(layerGap),
      "elk.spacing.nodeNode": String(nodeGap),
      "elk.spacing.edgeNode": "20",
      "elk.spacing.edgeEdge": "12",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.padding": "[top=0,left=0,bottom=0,right=0]",
    },
    children: sized.map((node) => ({ id: node.id, width: node.w, height: node.h })),
    edges: diagram.edges
      .filter((edge) => edge.from !== edge.to)
      .map((edge) => ({ id: edge.id, sources: [edge.from], targets: [edge.to] })),
  };

  const result = (await (await elk()).layout(graph)) as ElkResult;
  const placed = new Map<string, { x: number; y: number }>();
  for (const child of result.children ?? []) {
    if (typeof child.x === "number" && typeof child.y === "number") {
      placed.set(child.id, { x: child.x, y: child.y });
    }
  }

  return {
    ...diagram,
    nodes: sized.map((node) => {
      if (keep?.(node)) return node;
      const spot = placed.get(node.id);
      return spot ? { ...node, x: Math.round(spot.x), y: Math.round(spot.y) } : node;
    }),
  };
}

/** Bounding box of a laid-out diagram, for fitting the view after it lands. */
export function diagramBounds(diagram: Diagram): { x: number; y: number; w: number; h: number } {
  if (diagram.nodes.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of diagram.nodes) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + node.w);
    maxY = Math.max(maxY, node.y + node.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
