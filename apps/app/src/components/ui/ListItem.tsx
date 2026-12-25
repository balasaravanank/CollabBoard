/**
 * ListItem: one row in a list that leads somewhere. It is a button when it opens something and a plain
 * row when it is only a label, so the keyboard reaches exactly the rows that do something.
 */
import type { ReactNode } from "react";

export interface ListItemProps {
  title: string;
  subtitle?: string;
  meta?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  selected?: boolean;
  onSelect?: () => void;
}

export function ListItem({ title, subtitle, meta, leading, trailing, selected = false, onSelect }: ListItemProps) {
  const content = (
    <>
      {leading ? <span className="ui-item-leading">{leading}</span> : null}
      <span className="ui-item-main">
        <span className="ui-item-title">{title}</span>
        {subtitle ? <span className="ui-item-subtitle">{subtitle}</span> : null}
      </span>
      {meta ? <span className="ui-item-meta">{meta}</span> : null}
      {trailing ? <span className="ui-item-trailing">{trailing}</span> : null}
    </>
  );
  if (!onSelect) return <div className="ui-item" data-selected={selected ? "" : undefined}>{content}</div>;
  return (
    <button type="button" className="ui-item" data-selected={selected ? "" : undefined} aria-current={selected || undefined} onClick={onSelect}>
      {content}
    </button>
  );
}
