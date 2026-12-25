/**
 * Button. One implementation of the app's action control: a screen picks a variant, never a fill.
 *
 * Variants name what the action is for, not what it looks like: primary is the one action in a view,
 * secondary is an alternative, ghost sits in a toolbar, danger destroys something, link reads as text.
 * A busy button keeps its size and says so with aria-busy, so nothing on the row moves.
 */
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Spinner } from "./Spinner";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "link" | "chip";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "style"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  full?: boolean;
}

const VARIANT: Record<ButtonVariant, string> = { primary: "prominent", secondary: "subtle", ghost: "", danger: "", link: "", chip: "" };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", loading = false, leadingIcon, trailingIcon, full = false, children, disabled, type = "button", ...rest },
  ref,
) {
  const ui = VARIANT[variant];
  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      className={["doan-button", variant === "chip" ? "composer-chip" : "", full ? "ui-full" : "", variant === "danger" ? "ui-button-danger" : "", variant === "link" ? "ui-button-link" : ""].filter(Boolean).join(" ")}
      data-ui-variant={ui || undefined}
      data-ui-size={size === "md" ? undefined : size}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
    >
      {loading ? <Spinner size="sm" /> : leadingIcon}
      {children}
      {trailingIcon}
    </button>
  );
});
