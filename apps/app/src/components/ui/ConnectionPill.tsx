/**
 * ConnectionPill: the one place a screen says whether this board is shared or local. It is presentational;
 * the shell owns the probing and passes the answer in, so the pill can never claim Live on its own.
 */
export type LinkTone = "live" | "waiting" | "local" | "down";

export function ConnectionPill({ tone, label, title, onClick }: { tone: LinkTone; label: string; title?: string; onClick?: () => void }) {
  const body = (
    <>
      <span className="ui-connection-dot" aria-hidden="true" />
      <span className="ui-connection-label">{label}</span>
    </>
  );
  if (!onClick) {
    return (
      <span className="ui-connection" data-tone={tone} role="status" aria-live="polite" title={title}>
        {body}
      </span>
    );
  }
  return (
    <button type="button" className="ui-connection" data-tone={tone} title={title} onClick={onClick} aria-haspopup="dialog">
      {body}
    </button>
  );
}
