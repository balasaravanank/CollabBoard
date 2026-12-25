import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { parseStreamingSource } from "../src/parse.ts";
import { layoutDiagram, measureNode } from "../src/layout.ts";
import { applyDiagram, diagramMaps, moveNode, readDiagram } from "../src/records.ts";
import { DiagramStreamer } from "../src/streamer.ts";

const SOURCE = `flowchart LR
a[Sign up] --> b[Verify email]
b --> c{Email valid?}
c -->|yes| d[Dashboard]
c -->|no| b`;

function overlaps(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

test("layout places every node without overlaps and inside the graph", async () => {
  const { diagram } = parseStreamingSource(SOURCE);
  const laid = await layoutDiagram(diagram);
  assert.equal(laid.nodes.length, 4);
  for (const node of laid.nodes) {
    assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y));
    assert.ok(node.w > 0 && node.h > 0);
  }
  for (let i = 0; i < laid.nodes.length; i += 1) {
    for (let j = i + 1; j < laid.nodes.length; j += 1) {
      assert.equal(overlaps(laid.nodes[i], laid.nodes[j]), false, `nodes ${i} and ${j} overlap`);
    }
  }
});

test("a long label wraps instead of stretching the node forever", () => {
  const wide = measureNode({
    id: "n",
    label: "A rather long label that would run off a small card if it were allowed to",
    shape: "rect",
    x: 0,
    y: 0,
    w: 0,
    h: 0,
  });
  assert.ok(wide.w <= 240, `node width ${wide.w} stayed bounded`);
  assert.ok(wide.lines.length > 1);
});

test("a node a person dragged keeps its place through the next layout", async () => {
  const { diagram } = parseStreamingSource(SOURCE);
  const first = await layoutDiagram(diagram);
  const target = first.nodes[0];
  const second = await layoutDiagram(first, { keep: (node) => node.id === target.id });
  const kept = second.nodes.find((n) => n.id === target.id);
  assert.equal(kept?.x, target.x);
  assert.equal(kept?.y, target.y);
});

test("apply keeps a dragged node where the person left it", async () => {
  const doc = new Y.Doc();
  const { diagram } = parseStreamingSource(SOURCE);
  const laid = await layoutDiagram(diagram);
  applyDiagram(doc, "d1", laid, { final: false });

  const before = readDiagram(doc, "d1").nodes.find((n) => n.id === "a");
  assert.ok(before);
  moveNode(doc, "d1", "a", 640, 480);

  const relaid = await layoutDiagram(diagram);
  applyDiagram(doc, "d1", relaid, { final: false });
  const after = readDiagram(doc, "d1").nodes.find((n) => n.id === "a");
  assert.equal(after?.x, 640);
  assert.equal(after?.y, 480);
  assert.equal(after?.moved, true);
});

test("a final pass clears nodes the finished source no longer has", async () => {
  const doc = new Y.Doc();
  const full = parseStreamingSource(SOURCE).diagram;
  applyDiagram(doc, "d1", await layoutDiagram(full), { final: false });
  assert.equal(readDiagram(doc, "d1").nodes.length, 4);

  const shorter = parseStreamingSource("flowchart LR\na[Sign up] --> b[Verify email]").diagram;
  applyDiagram(doc, "d1", await layoutDiagram(shorter), { final: true });
  const left = readDiagram(doc, "d1");
  assert.equal(left.nodes.length, 2);
  assert.equal(left.diagram.edges.length, 1);
});

test("two rooms that exchange one update end up with the same diagram", async () => {
  const mine = new Y.Doc();
  const theirs = new Y.Doc();

  const { diagram } = parseStreamingSource(SOURCE);
  applyDiagram(mine, "d1", await layoutDiagram(diagram), { final: true });

  Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine));
  const inTheirs = readDiagram(theirs, "d1");
  assert.equal(inTheirs.nodes.length, 4);
  assert.equal(inTheirs.diagram.edges.length, 4);

  // They drag a node; we take their update and see it, without losing our own edits.
  moveNode(theirs, "d1", "b", 900, 200);
  Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs));
  const node = readDiagram(mine, "d1").nodes.find((n) => n.id === "b");
  assert.equal(node?.x, 900);
});

test("the streamer grows the room one statement at a time and finishes clean", async () => {
  const doc = new Y.Doc();
  const passes: number[] = [];
  const streamer = new DiagramStreamer(doc, {
    diagramId: "job1",
    prompt: "how signing up works",
    by: "Bala",
    minInterval: 0,
    onPass: (info) => passes.push(info.nodes),
  });

  for (const line of SOURCE.split("\n")) {
    streamer.push(`${line}\n`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  streamer.finish();
  await streamer.done;

  const { nodes, edges, jobs } = diagramMaps(doc);
  assert.equal(nodes.size, 4);
  assert.equal(edges.size, 4);
  const job = jobs.get("job1");
  assert.equal(job?.status, "done");
  assert.equal(job?.prompt, "how signing up works");
  assert.ok(job?.mermaid.startsWith("flowchart LR"));
  assert.ok(passes.length >= 2, `expected several passes, got ${passes.length}`);
  assert.equal(passes[passes.length - 1], 4);
});

test("a failed stream keeps the partial picture and records the error", async () => {
  const doc = new Y.Doc();
  const streamer = new DiagramStreamer(doc, { diagramId: "job2", prompt: "x", minInterval: 0 });
  streamer.push("flowchart LR\na[One] --> b[Two]\n");
  await new Promise((resolve) => setTimeout(resolve, 20));
  streamer.fail("model went away");
  await streamer.done;
  const { nodes, jobs } = diagramMaps(doc);
  assert.equal(nodes.size, 2);
  assert.equal(jobs.get("job2")?.status, "failed");
  assert.equal(jobs.get("job2")?.error, "model went away");
});
