/**
 * Popover: a floating panel anchored to its trigger. Escape and a click outside close it, focus goes back
 * to the trigger, and the trigger says whether it is open.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export interface PopoverProps {
  trigger: (props: { open: boolean; toggle: () => void; id: string }) => ReactNode;
  children: ReactNode;
  align?: "start" | "end";
  label: string;
  width?: number;
}

export function Popover({ trigger, children, align = "start", label, width }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    const onClick = (event: MouseEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("mousedown", onClick);
    wrap.current?.querySelector<HTMLElement>("[data-autofocus], button, input, select, textarea, [tabindex]")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  useEffect(() => {
    if (!open && returnTo.current) returnTo.current.focus();
  }, [open]);

  return (
    <div className="ui-popover-wrap" ref={wrap}>
      {trigger({ open, toggle: () => setOpen((value) => !value), id })}
      {open ? (
        <div className="ui-popover" id={id} role="dialog" aria-label={label} data-align={align} style={width ? { width } : undefined}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
