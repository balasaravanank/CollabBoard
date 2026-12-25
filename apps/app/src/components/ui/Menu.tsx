/**
 * Menu: a list of actions in a popover. Arrow keys move, Enter runs, Escape closes and returns focus.
 * An item that is disabled stays in the list and says why through its label, never silently absent.
 */
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

export interface MenuItemSpec {
  id: string;
  label: string;
  hint?: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export function Menu({ items, onClose, label }: { items: Array<MenuItemSpec | "separator">; onClose: () => void; label: string }) {
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const first = list.current?.querySelector<HTMLButtonElement>(".doan-menu-item:not([data-disabled])");
    first?.focus();
  }, []);

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const nodes = [...(list.current?.querySelectorAll<HTMLButtonElement>(".doan-menu-item:not([data-disabled])") ?? [])];
    const at = nodes.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      nodes[(at + 1) % nodes.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      nodes[(at - 1 + nodes.length) % nodes.length]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  return (
    <div className="doan-floating doan-menu" role="menu" aria-label={label} ref={list} onKeyDown={move}>
      {items.map((item, index) =>
        item === "separator" ? (
          <div key={`sep-${index}`} className="doan-menu-sep" role="separator" />
        ) : (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            className="doan-menu-item"
            data-disabled={item.disabled ? "" : undefined}
            disabled={item.disabled}
            onClick={() => {
              item.onSelect();
              onClose();
            }}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.hint ? <span className="sub">{item.hint}</span> : null}
          </button>
        ),
      )}
    </div>
  );
}
