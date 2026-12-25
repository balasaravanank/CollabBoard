/** Divider: a hairline between groups. Horizontal by default; vertical inside a toolbar row. */
export function Divider({ vertical = false }: { vertical?: boolean }) {
  return <span className={vertical ? "ui-divider is-vertical" : "ui-divider"} role="separator" aria-orientation={vertical ? "vertical" : "horizontal"} />;
}
