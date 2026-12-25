/** Textarea: several lines, same edge and states as Input. */
import { forwardRef, type TextareaHTMLAttributes } from "react";

export interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className" | "style"> {
  invalid?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea({ invalid = false, rows = 4, ...rest }, ref) {
  return <textarea {...rest} ref={ref} rows={rows} className="doan-textarea" aria-invalid={invalid || undefined} />;
});
