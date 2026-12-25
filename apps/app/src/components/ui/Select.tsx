/**
 * Select. A native select, kept native on purpose: it gets the platform's keyboard, type-ahead and
 * mobile picker for free, and it is the one control a canvas app has no reason to redraw.
 */
import { forwardRef, type SelectHTMLAttributes } from "react";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "className" | "style" | "children" | "size"> {
  options: SelectOption[];
  size?: "sm" | "md";
  invalid?: boolean;
  /** chip keeps the compact composer look; field is the bordered form control. */
  variant?: "field" | "chip";
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ options, size = "md", invalid = false, variant = "field", ...rest }, ref) {
  if (variant === "chip") {
    return (
      <select {...rest} ref={ref} className="composer-chip" aria-invalid={invalid || undefined}>
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <span className="ui-select-wrap" data-size={size}>
      <select {...rest} ref={ref} className="ui-select" aria-invalid={invalid || undefined}>
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <span className="ui-select-caret" aria-hidden="true">
        ▾
      </span>
    </span>
  );
});
