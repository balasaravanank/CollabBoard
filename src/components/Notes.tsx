import { useEffect, useRef } from "react";
import type { Room } from "../lib/room";
import { LOCAL_ORIGIN } from "../lib/room";
import { newTask } from "../lib/plan";
import type { Task } from "../lib/types";
import * as Y from "yjs";

interface Props {
  room: Room;
  onTaskCreated: (title: string) => void;
}

/** Apply the difference between two strings to a Y.Text as one delete and one insert. */
function applyDiff(text: Y.Text, next: string): void {
  const prev = text.toString();
  let start = 0;
  while (start < prev.length && start < next.length && prev[start] === next[start]) start++;
  let endPrev = prev.length;
  let endNext = next.length;
  while (endPrev > start && endNext > start && prev[endPrev - 1] === next[endNext - 1]) {
    endPrev--;
    endNext--;
  }
  text.doc?.transact(() => {
    if (endPrev > start) text.delete(start, endPrev - start);
    if (endNext > start) text.insert(start, next.slice(start, endNext));
  }, LOCAL_ORIGIN);
}

/** Shift a caret position through a Yjs delta so it stays put when a peer types. */
function shiftIndex(index: number, delta: { retain?: number; insert?: string | object; delete?: number }[]): number {
  let cursor = 0;
  let result = index;
  for (const op of delta) {
    if (op.retain) {
      cursor += op.retain;
    } else if (op.insert !== undefined) {
      const len = typeof op.insert === "string" ? op.insert.length : 1;
      if (cursor <= index) result += len;
    } else if (op.delete) {
      if (cursor < index) result -= Math.min(op.delete, index - cursor);
    }
  }
  return Math.max(0, result);
}

export function Notes({ room, onTaskCreated }: Props) {
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    area.value = room.notes.toString();

    const observer = (event: Y.YTextEvent, tx: Y.Transaction) => {
      if (tx.origin === LOCAL_ORIGIN) return;
      const { selectionStart, selectionEnd } = area;
      const delta = event.delta;
      area.value = room.notes.toString();
      area.setSelectionRange(shiftIndex(selectionStart, delta), shiftIndex(selectionEnd, delta));
    };
    room.notes.observe(observer);
    return () => room.notes.unobserve(observer);
  }, [room]);

  const makeTask = () => {
    const area = areaRef.current;
    if (!area) return;
    const { value, selectionStart, selectionEnd } = area;
    let title = value.slice(selectionStart, selectionEnd).trim();
    if (!title) {
      // No selection: use the line the caret is on.
      const lineStart = value.lastIndexOf("\n", selectionStart - 1) + 1;
      const lineEndRaw = value.indexOf("\n", selectionStart);
      const lineEnd = lineEndRaw === -1 ? value.length : lineEndRaw;
      title = value.slice(lineStart, lineEnd).replace(/^[-*\d.\s[\]]+/, "").trim();
    }
    if (!title) return;
    const task: Task = newTask(title.slice(0, 140), "todo");
    room.doc.transact(() => room.tasks.set(task.id, task), LOCAL_ORIGIN);
    onTaskCreated(task.title);
  };

  return (
    <div className="notes">
      <div className="notes-head">
        <div>
          <h2>Shared notes</h2>
          <p>Everyone in the room edits the same page. Select a line and turn it into a task.</p>
        </div>
        <button className="btn primary" onClick={makeTask}>
          Make task from selection
        </button>
      </div>
      <textarea
        ref={areaRef}
        className="notes-area"
        spellCheck
        placeholder="Paste references, jot ideas, plan the week..."
        onInput={(e) => applyDiff(room.notes, e.currentTarget.value)}
      />
    </div>
  );
}
