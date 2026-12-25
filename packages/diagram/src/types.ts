/** The diagram model CollabBoard stores. Plain JSON, so it syncs through Yjs as-is. */

/** A node's outline, from Mermaid's own shape names (see @open-pencil/mermaid). */
export type NodeShape = string;

export interface DiagramNode {
  /** Mermaid's own node id, which is stable across a re-parse of the same source. */
  id: string;
  label: string;
  shape: NodeShape;
  /** Subgraph title when the node sits inside one, else undefined. */
  group?: string;
  /** Top-left corner and size in board world units, filled in by the layout pass. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Class names from `class`/`classDef`, kept so styling can follow the source later. */
  classes?: string[];
}

export type EdgeStroke = "normal" | "thick" | "dotted" | "invisible";

export interface DiagramEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  stroke: EdgeStroke;
  startArrow: boolean;
  endArrow: boolean;
}

export type FlowDirection = "TB" | "BT" | "LR" | "RL";

export interface Diagram {
  direction: FlowDirection;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  /** Titles of the subgraphs the nodes came from, in source order. */
  groups: string[];
}
