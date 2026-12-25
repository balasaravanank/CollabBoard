/** Radio group: one choice from a short list, with arrow keys moving the choice. */
import { useRef, type KeyboardEvent } from "react";

export interface RadioOption {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

export function RadioGroup({ name, value, options, onChange, label }: { name: string; value: string; options: RadioOption[]; onChange: (next: string) => void; label: string }) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);

  const move = (event: KeyboardEvent<HTMLInputElement>, index: number) => {
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const enabled = options.map((option, position) => ({ option, position })).filter((entry) => !entry.option.disabled);
    const at = enabled.findIndex((entry) => entry.position === index);
    const next = enabled[(at + step + enabled.length) % enabled.length];
    if (!next) return;
    onChange(next.option.value);
    refs.current[next.position]?.focus();
  };

  return (
    <div className="ui-radio-group" role="radiogroup" aria-label={label}>
      {options.map((option, index) => (
        <label key={option.value} className="ui-radio" data-disabled={option.disabled ? "" : undefined}>
          <input
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            disabled={option.disabled}
            onChange={() => onChange(option.value)}
            onKeyDown={(event) => move(event, index)}
          />
          <span className="ui-radio-dot" aria-hidden="true" />
          <span className="ui-check-text">
            <span className="ui-check-label">{option.label}</span>
            {option.hint ? <span className="ui-check-hint">{option.hint}</span> : null}
          </span>
        </label>
      ))}
    </div>
  );
}
