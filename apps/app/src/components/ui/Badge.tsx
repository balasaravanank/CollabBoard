/** Badge: a small state word. Tone carries the meaning; the text always says it too. */
export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: string }) {
  return (
    <span className="ui-badge" data-tone={tone}>
      {children}
    </span>
  );
}
