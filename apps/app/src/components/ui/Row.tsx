/**
 * Row: the app's one settings row. A label and its note on the left, the control on the right, a
 * hairline between rows. The trailing slot takes any primitive; nothing here draws a control itself.
 */
import type { ReactNode } from "react";

export interface RowProps {
  label: string;
  description?: string;
  trailing?: ReactNode;
  /** Stacks the control under the text, for something wide like a key field. */
  stacked?: boolean;
  tone?: "default" | "danger";
}

export function Row({ label, description, trailing, stacked = false, tone = "default" }: RowProps) {
  return (
    <div className="ui-row" data-stacked={stacked ? "" : undefined} data-tone={tone === "danger" ? "danger" : undefined}>
      <div className="ui-row-main">
        <span className="ui-row-label">{label}</span>
        {description ? <span className="ui-row-note">{description}</span> : null}
      </div>
      {trailing ? <div className="ui-row-trailing">{trailing}</div> : null}
    </div>
  );
}
