/** Spinner: work in progress, sized to the line it sits in. Reduced motion stops it as a still mark. */
export function Spinner({ size = "md", label = "Working" }: { size?: "sm" | "md"; label?: string }) {
  return <span className="doan-spinner" data-ui-size={size === "sm" ? "sm" : undefined} role="status" aria-label={label} />;
}
