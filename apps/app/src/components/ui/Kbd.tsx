/** Kbd: a key or shortcut, inline in a line of text or at the end of a menu row. */
export function Kbd({ children, onProminent = false }: { children: string; onProminent?: boolean }) {
  return (
    <kbd className="doan-kbd" data-ui-variant={onProminent ? "on-prominent" : undefined} data-ui-size="sm">
      {children}
    </kbd>
  );
}
