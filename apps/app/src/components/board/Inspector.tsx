/**
 * The inspector: what is selected, and everything you can do to it without leaving the canvas.
 *
 * It edits the same shape records the drawing tools write, through the same transaction, so an edit here
 * is undoable and reaches everyone else exactly like a drawn stroke.
 */
import { Button, Divider, IconButton, Tooltip } from "../ui";
import { PALETTE } from "../../lib/types";

export type AlignKind = "left" | "centre" | "right" | "top" | "middle" | "bottom";

const ALIGN: Array<{ kind: AlignKind; label: string; path: string }> = [
  { kind: "left", label: "Align left", path: "M4 3v18M8 8h9M8 16h5" },
  { kind: "centre", label: "Align centre", path: "M12 3v18M7 8h10M9 16h6" },
  { kind: "right", label: "Align right", path: "M20 3v18M7 8h9M11 16h5" },
  { kind: "top", label: "Align top", path: "M3 4h18M8 8v9M16 8v5" },
  { kind: "middle", label: "Align middle", path: "M3 12h18M8 7v10M16 9v6" },
  { kind: "bottom", label: "Align bottom", path: "M3 20h18M8 7v9M16 11v5" },
];

export interface InspectorProps {
  count: number;
  colour: string | null;
  size: number | null;
  onColour: (colour: string) => void;
  onSize: (size: number) => void;
  onAlign: (kind: AlignKind) => void;
  onOrder: (kind: "front" | "back") => void;
  onDelete: () => void;
  onClear: () => void;
}

export function Inspector({ count, colour, size, onColour, onSize, onAlign, onOrder, onDelete, onClear }: InspectorProps) {
  if (count === 0) return null;
  return (
    <div className="board-inspector" role="toolbar" aria-label={`${count} selected`}>
      <span className="board-inspector-count">{count === 1 ? "1 shape" : `${count} shapes`}</span>

      <div className="board-inspector-colours" role="group" aria-label="Stroke colour">
        {PALETTE.map((swatch) => (
          <button
            key={swatch}
            type="button"
            className="board-swatch"
            style={{ background: swatch }}
            aria-label={`Colour ${swatch}`}
            aria-pressed={colour === swatch}
            data-active={colour === swatch ? "" : undefined}
            onClick={() => onColour(swatch)}
          />
        ))}
      </div>

      <Divider vertical />

      <label className="board-inspector-size">
        <span>Width</span>
        <input type="range" min={1} max={12} step={1} value={size ?? 2} onChange={(event) => onSize(Number(event.target.value))} aria-label="Stroke width" />
        <span className="board-inspector-value">{size ?? "—"}</span>
      </label>

      <Divider vertical />

      <div className="board-inspector-group" role="group" aria-label="Align">
        {ALIGN.map((entry) => (
          <Tooltip key={entry.kind} label={entry.label}>
            <IconButton
              label={entry.label}
              size="xs"
              onClick={() => onAlign(entry.kind)}
              icon={
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                  <path d={entry.path} />
                </svg>
              }
            />
          </Tooltip>
        ))}
      </div>

      <Divider vertical />

      <div className="board-inspector-group" role="group" aria-label="Order">
        <Tooltip label="Bring to front">
          <IconButton label="Bring to front" size="xs" onClick={() => onOrder("front")} icon={<span aria-hidden="true">↑</span>} />
        </Tooltip>
        <Tooltip label="Send to back">
          <IconButton label="Send to back" size="xs" onClick={() => onOrder("back")} icon={<span aria-hidden="true">↓</span>} />
        </Tooltip>
      </div>

      <Divider vertical />

      <Button variant="danger" size="sm" onClick={onDelete}>
        Delete
      </Button>
      <Button variant="ghost" size="sm" onClick={onClear}>
        Done
      </Button>
    </div>
  );
}
