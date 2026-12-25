/**
 * Input. A single line of text with the app's focus edge, an optional trailing label and an invalid state.
 * The label itself belongs to Field, which wires the id and the hint for the caller.
 */
import { forwardRef, type InputHTMLAttributes } from "react";

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "style" | "size"> {
  size?: "sm" | "md";
  trailing?: string;
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ size = "md", trailing, invalid = false, ...rest }, ref) {
  const control = <input {...rest} ref={ref} className="doan-input-control" aria-invalid={invalid || undefined} />;
  if (!trailing) {
    return (
      <span className="doan-input ui-input-wrap" data-ui-size={size === "sm" ? "sm" : undefined} data-ui-trailing={undefined}>
        {control}
      </span>
    );
  }
  return (
    <span className="doan-input ui-input-wrap" data-ui-trailing="" data-ui-size={size === "sm" ? "sm" : undefined}>
      {control}
      <span className="doan-input-label">{trailing}</span>
    </span>
  );
});
