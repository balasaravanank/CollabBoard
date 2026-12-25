/**
 * Dialog: a modal panel. It traps Tab, closes on Escape and on the scrim, and puts focus back on whatever
 * opened it. The title is the dialog's accessible name, so it is never an unlabelled box.
 */
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "./IconButton";

export interface DialogProps {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}

export function Dialog({ title, description, onClose, children, footer, width = 460 }: DialogProps) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(document.activeElement as HTMLElement | null);
  // The close handler is a fresh closure on every render; keeping it in a ref is what stops the effect
  // below from re-running on each keystroke and pulling focus back out of the dialog.
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const node = panel.current;
    const focusable = () => [...(node?.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])') ?? [])].filter((element) => !element.hasAttribute("disabled"));
    focusable()[0]?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close.current();
        return;
      }
      if (event.key !== "Tab") return;
      const nodes = focusable();
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = overflow;
      opener.current?.focus();
    };
  }, []);

  return createPortal(
    <div className="ui-scrim" onMouseDown={(event) => event.target === event.currentTarget && close.current()}>
      <div className="ui-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={description ? `${id}-desc` : undefined} ref={panel} style={{ width }}>
        <div className="ui-dialog-head">
          <div>
            <h2 className="ui-dialog-title" id={`${id}-title`}>
              {title}
            </h2>
            {description ? (
              <p className="ui-dialog-desc" id={`${id}-desc`}>
                {description}
              </p>
            ) : null}
          </div>
          <IconButton icon={<span aria-hidden="true">×</span>} label="Close" onClick={() => close.current()} size="xs" />
        </div>
        <div className="ui-dialog-body">{children}</div>
        {footer ? <div className="ui-dialog-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
