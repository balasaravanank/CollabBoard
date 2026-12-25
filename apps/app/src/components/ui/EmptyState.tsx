/** EmptyState: what is missing, why, and the one thing to do about it. Art is optional. */
import type { ReactNode } from "react";

export function EmptyState({ title, body, action, art }: { title: string; body: string; action?: ReactNode; art?: ReactNode }) {
  return (
    <div className="ui-empty">
      {art ? <div className="ui-empty-art">{art}</div> : null}
      <p className="ui-empty-title">{title}</p>
      <p className="ui-empty-body">{body}</p>
      {action ? <div className="ui-empty-action">{action}</div> : null}
    </div>
  );
}
