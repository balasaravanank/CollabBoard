/**
 * TreeRow: a row in the project tree. Indent is depth, the caret is a real button that does not select
 * the row, and the row itself is a button so Enter opens it. The selected row is aria-current.
 */
import { useEffect, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from "react";
import { Input } from "./Input";

export interface TreeRowProps {
  label: string;
  depth?: number;
  icon?: ReactNode;
  count?: number;
  selected?: boolean;
  hasChildren?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  onSelect?: () => void;
  trailing?: ReactNode;
  title?: string;
  /** Dragging this row to another one. */
  onDragStart?: () => void;
  onDragOver?: () => void;
  onDrop?: () => void;
  dropActive?: boolean;
  /** Double-click to rename in place, or open the editor from outside (a menu item). */
  onRename?: (name: string) => void;
  editing?: boolean;
  onEditEnd?: () => void;
}

export function TreeRow({ label, depth = 0, icon, count, selected = false, hasChildren = false, expanded = false, onToggle, onSelect, trailing, title, onDragStart, onDragOver, onDrop, dropActive = false, onRename, editing: editingProp = false, onEditEnd }: TreeRowProps) {
  const [editing, setEditing] = useState(editingProp);
  const [draft, setDraft] = useState(label);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editingProp) return;
    setDraft(label);
    setEditing(true);
  }, [editingProp, label]);

  useEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);

  const finish = () => {
    setEditing(false);
    onEditEnd?.();
  };

  const commit = () => {
    const next = draft.trim();
    finish();
    if (next && next !== label) onRename?.(next);
  };
  const toggle = (event: MouseEvent) => {
    event.stopPropagation();
    onToggle?.();
  };
  const drag = (event: DragEvent<HTMLDivElement>) => {
    if (!onDragStart) return;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", label);
    onDragStart();
  };

  const drop = (event: DragEvent<HTMLDivElement>) => {
    if (!onDrop) return;
    event.preventDefault();
    event.stopPropagation();
    onDrop();
  };

  return (
    <div
      className="ui-tree-row"
      data-selected={selected ? "" : undefined}
      data-drop={dropActive ? "" : undefined}
      style={{ ["--tree-depth" as string]: String(depth) }}
      draggable={Boolean(onDragStart) && !editing}
      onDragStart={drag}
      onDragOver={(event) => {
        if (!onDragOver) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        onDragOver();
      }}
      onDrop={drop}
    >
      {hasChildren ? (
        <button type="button" className="ui-tree-caret" aria-label={expanded ? `Collapse ${label}` : `Expand ${label}`} aria-expanded={expanded} onClick={toggle}>
          <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
        </button>
      ) : (
        <span className="ui-tree-caret-space" aria-hidden="true" />
      )}
      {editing ? (
        <Input
          ref={input}
          size="sm"
          value={draft}
          aria-label={`Rename ${label}`}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
            if (event.key === "Escape") {
              setDraft(label);
              finish();
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="ui-tree-main"
          onClick={onSelect}
          onDoubleClick={() => {
            if (!onRename) return;
            setDraft(label);
            setEditing(true);
          }}
          aria-current={selected || undefined}
          title={onRename ? `${title ?? label} (double-click to rename)` : (title ?? label)}
        >
          {icon ? <span className="ui-tree-icon">{icon}</span> : null}
          <span className="ui-tree-label">{label}</span>
          {typeof count === "number" ? <span className="ui-tree-count">{count}</span> : null}
        </button>
      )}
      {trailing ? <span className="ui-tree-trailing">{trailing}</span> : null}
    </div>
  );
}
