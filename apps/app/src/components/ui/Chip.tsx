/** Chip: a filter or a token, with an optional remove button that is reachable by keyboard. */
import type { ReactNode } from "react";
import { IconButton } from "./IconButton";

export function Chip({ children, onRemove, removeLabel = "Remove", onClick, pressed }: { children: ReactNode; onRemove?: () => void; removeLabel?: string; onClick?: () => void; pressed?: boolean }) {
  const body = onClick ? (
    <button type="button" className="doan-chip" onClick={onClick} aria-pressed={pressed}>
      {children}
    </button>
  ) : (
    <span className="doan-chip">{children}</span>
  );
  if (!onRemove) return body;
  return (
    <span className="ui-chip-with-remove">
      {body}
      <IconButton icon={<span aria-hidden="true">×</span>} label={removeLabel} size="xs" onClick={onRemove} />
    </span>
  );
}
