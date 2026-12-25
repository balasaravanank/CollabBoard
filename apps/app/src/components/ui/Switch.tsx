/** Switch: an on/off setting that applies immediately, announced as a switch rather than a checkbox. */
export function Switch({ checked, onChange, label, hint, disabled = false }: { checked: boolean; onChange: (next: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className="ui-switch-row">
      <span className="ui-switch-text">
        <span className="ui-check-label">{label}</span>
        {hint ? <span className="ui-check-hint">{hint}</span> : null}
      </span>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} className="doan-switch" disabled={disabled} onClick={() => onChange(!checked)} />
    </label>
  );
}
