import test from "node:test";
import assert from "node:assert/strict";
import { extractMermaid, sanitizeLabels } from "../src/stream.ts";
import { parseStreamingSource } from "../src/parse.ts";

const CLEAN = `flowchart LR
idea[Idea] --> shape[Shape it]
shape --> ship[Ship]
ship --> learn[Learn]`;

test("extract keeps the header and statements from a fenced answer with prose around it", () => {
  const answer = ["Sure, here is a flowchart:", "", "```mermaid", CLEAN, "```", "", "Ask me for changes."].join("\n");
  const { source, header, statements } = extractMermaid(answer, true);
  assert.equal(header?.keyword, "flowchart");
  assert.equal(header?.direction, "LR");
  assert.equal(statements, 3);
  assert.equal(source.split("\n").length, 4);
  assert.ok(!source.includes("```"));
  assert.ok(!source.includes("Ask me"));
});

test("extract drops a half-written trailing line while the stream is open", () => {
  const partial = "flowchart LR\nidea[Idea] --> shape[Sha";
  const { source } = extractMermaid(partial, false);
  assert.equal(source, "");
  // A newline means the line is whole; without one it may still be growing.
  const finished = extractMermaid("flowchart LR\nidea[Idea] --> shape[Shaped]\n", false);
  assert.equal(finished.source, "flowchart LR\nidea[Idea] --> shape[Shaped]");
});

test("extract supplies a header when the model forgets one", () => {
  const { source } = extractMermaid("a[One] --> b[Two]", true);
  assert.ok(source.startsWith("flowchart TB"));
});

test("sanitizeLabels quotes a label the grammar would choke on, and leaves shapes alone", () => {
  assert.equal(sanitizeLabels("flowchart TB\na[User (new)] --> b[Ok]"), 'flowchart TB\na["User (new)"] --> b[Ok]');
  assert.equal(sanitizeLabels("flowchart TB\ndb[(Database)]"), "flowchart TB\ndb[(Database)]");
  assert.equal(sanitizeLabels('flowchart TB\na([Pill]) --> b{Choice?}'), "flowchart TB\na([Pill]) --> b{Choice?}");
});

test("parse reads nodes, shapes, edge labels and arrows", () => {
  const source = `flowchart LR
a[Sign up] --> b[Verify email]
b --> c{Email valid?}
c -->|yes| d[Dashboard]
c -.->|no| b`;
  const { diagram, ok } = parseStreamingSource(source);
  assert.equal(ok, true);
  assert.deepEqual(
    diagram.nodes.map((n) => [n.id, n.shape, n.label]),
    [
      ["a", "rect", "Sign up"],
      ["b", "rect", "Verify email"],
      ["c", "diam", "Email valid?"],
      ["d", "rect", "Dashboard"],
    ],
  );
  assert.equal(diagram.edges.length, 4);
  assert.equal(diagram.edges[2].label, "yes");
  assert.equal(diagram.edges[3].stroke, "dotted");
  assert.equal(diagram.edges[3].endArrow, true);
});

test("parse survives one malformed statement in the middle", () => {
  const source = `flowchart TB
a[One] --> b[Two]
this line is not mermaid at all
b --> c[Three]`;
  // Mermaid names the bad line, so only that line is dropped and the rest still parses.
  const result = parseStreamingSource(source);
  assert.equal(result.ok, true);
  assert.deepEqual(result.diagram.nodes.map((n) => n.id), ["a", "b", "c"]);
  assert.equal(result.dropped, 1);
});

test("parse reports ok:false rather than throwing when nothing parses yet", () => {
  const result = parseStreamingSource("flowchart TB\na[unclosed");
  assert.equal(result.ok, false);
  assert.equal(result.diagram.nodes.length, 0);
});
