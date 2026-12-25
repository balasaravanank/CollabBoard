/**
 * Toast: a short confirmation that something landed. It is announced politely, dismisses itself, and can
 * be dismissed by hand. Anything that needs a decision is a Banner or a Dialog, not a toast.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export type ToastTone = "neutral" | "success" | "danger";

interface ToastSpec {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastApi {
  show: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastApi>({ show: () => {} });

export function useToast(): ToastApi {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastSpec[]>([]);
  const next = useRef(1);

  const show = useCallback((message: string, tone: ToastTone = "neutral") => {
    const id = next.current++;
    setToasts((current) => [...current, { id, message, tone }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 5000);
  }, []);

  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div className="ui-toasts" role="status" aria-live="polite">
          {toasts.map((toast) => (
            <div key={toast.id} className="ui-toast" data-tone={toast.tone}>
              <span>{toast.message}</span>
              <button type="button" className="ui-toast-close" aria-label="Dismiss" onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))}>
                ×
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

/** For a screen that has something to say on arrival and no toast provider above it. */
export function useDismissed(delay = 5000): [boolean, () => void] {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), delay);
    return () => window.clearTimeout(timer);
  }, [delay]);
  return [visible, () => setVisible(false)];
}
