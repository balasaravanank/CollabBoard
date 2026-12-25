/** IconButton: a button whose only content is a mark, so it must carry a label for anyone not seeing it. */
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Spinner } from "./Spinner";

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "style" | "children"> {
  icon: ReactNode;
  /** The accessible name. Required: an icon alone is invisible to a screen reader. */
  label: string;
  variant?: "ghost" | "secondary" | "accent";
  size?: "xs" | "sm" | "md";
  loading?: boolean;
  pressed?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, variant = "ghost", size = "sm", loading = false, pressed, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      className="doan-icon-button"
      data-ui-variant={variant === "ghost" ? undefined : variant}
      data-ui-size={size === "md" ? "md" : size === "xs" ? "xs" : undefined}
      aria-label={label}
      aria-pressed={pressed}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
    >
      {loading ? <Spinner size="sm" /> : icon}
    </button>
  );
});
