/** Banner: a standing message about the whole view, with an optional action. Tones carry state only. */
import type { ReactNode } from "react";

export function Banner({ tone = "neutral", title, children, action }: { tone?: "neutral" | "success" | "warning" | "danger"; title?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="ui-banner" data-tone={tone} role={tone === "danger" ? "alert" : "status"}>
      <div className="ui-banner-main">
        {title ? <span className="ui-banner-title">{title}</span> : null}
        <span className="ui-banner-text">{children}</span>
      </div>
      {action ? <div className="ui-banner-action">{action}</div> : null}
    </div>
  );
}
