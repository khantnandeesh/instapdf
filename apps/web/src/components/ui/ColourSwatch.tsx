/**
 * A square that shows a colour and opens the device's own colour picker: the way to any colour
 * beside a short list of named ones. 44px, the shared field look.
 */
export function ColourSwatch({ id, label, value, onChange, disabled }: { id: string; label: string; /** #rrggbb */ value: string; onChange: (hex: string) => void; disabled?: boolean }) {
  return (
    <label htmlFor={id} className="ip-field relative grid size-11 shrink-0 cursor-pointer place-items-center overflow-hidden has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus has-[:disabled]:cursor-default has-[:disabled]:opacity-50" title={label}>
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" className="size-6 rounded-full border border-sand" style={{ background: value }} />
      <input id={id} type="color" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value.toLowerCase())} className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default" data-testid="colour-swatch" />
    </label>
  );
}
