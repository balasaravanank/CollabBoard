/** Checkbox: a tick with its label as one hit area. */
import { forwardRef, type InputHTMLAttributes } from "react";

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "style" | "type"> {
  label: string;
  hint?: string;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox({ label, hint, id, ...rest }, ref) {
  return (
    <label className="ui-check" htmlFor={id}>
      <input {...rest} ref={ref} id={id} type="checkbox" className="doan-checkbox" />
      <span className="ui-check-text">
        <span className="ui-check-label">{label}</span>
        {hint ? <span className="ui-check-hint">{hint}</span> : null}
      </span>
    </label>
  );
});
