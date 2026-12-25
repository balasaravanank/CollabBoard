/**
 * Tooltip: a short hint on hover and on keyboard focus, never the only place a fact lives. The text is
 * bound with aria-describedby, so a screen reader hears it when the trigger is focused.
 */
import { useId, useState, type ReactNode } from "react";

export function Tooltip({ label, children, side = "top" }: { label: string; children: ReactNode; side?: "top" | "bottom" | "right" }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className="ui-tooltip-wrap" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}>
      <span aria-describedby={open ? id : undefined} className="ui-tooltip-trigger">
        {children}
      </span>
      {open ? (
        <span role="tooltip" id={id} className="ui-tooltip" data-side={side}>
          {label}
        </span>
      ) : null}
    </span>
  );
}
