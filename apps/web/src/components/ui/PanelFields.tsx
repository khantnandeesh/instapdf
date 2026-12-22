import type { HTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

/**
 * The fields of a dense panel that floats on the page (the forms mode's field panel, spec U7 §8): the
 * kit's field, switch and colour well at 30 px (40 px for a finger), each with its label beside it and
 * not above. The sizes are modifier classes (`ip-field--xs`, `mp-switch-track--xs` in globals.css) and
 * these parts are a file of their own, so the 44 px parts that every tool loads do not grow.
 */

/** A label beside its control or controls. With `htmlFor` it is the control's `<label>`; without, name the row as a group. */
export function PanelRow({ label, htmlFor, className, children, ...rest }: { label: string; htmlFor?: string } & HTMLAttributes<HTMLDivElement>) {
  const words = "font-medium whitespace-nowrap text-muted";
  return (
    <div className={cx("flex min-h-8 items-center gap-1.5", className)} {...rest}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className={words}>
          {label}
        </label>
      ) : (
        <span className={words}>{label}</span>
      )}
      {children}
    </div>
  );
}

/**
 * One line of text, or several with `rows`. The caller holds the text as typed; `onCommit` says when
 * to take it: the focus has left, or Enter in a one-line field. What follows the field (a note under
 * it) is `children`.
 */
export function PanelText({
  id,
  label,
  value,
  onChange,
  onCommit,
  placeholder,
  inputMode,
  invalid,
  describedBy,
  rows,
  className,
  children,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onCommit: () => void;
  placeholder?: string;
  inputMode?: "numeric";
  invalid?: boolean;
  describedBy?: string;
  rows?: number;
  className?: string;
  children?: ReactNode;
}) {
  const shared = { id, value, placeholder, "aria-invalid": invalid || undefined, "aria-describedby": describedBy, onBlur: onCommit, className: "ip-field ip-field--xs" };
  return (
    <PanelRow label={label} htmlFor={id} className={className}>
      {rows ? (
        <textarea {...shared} rows={rows} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input {...shared} autoComplete="off" spellCheck={false} inputMode={inputMode} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === "Enter" && onCommit()} />
      )}
      {children}
    </PanelRow>
  );
}

/** On or off: the kit's switch at 34 × 20, its label after it. The whole row is the hit area. */
export function PanelSwitch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className={cx("relative flex min-h-8 items-center gap-1.5 select-none", disabled ? "opacity-50" : "cursor-pointer")}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer absolute inset-0 z-10 m-0 size-full cursor-[inherit] appearance-none opacity-0" />
      <span aria-hidden="true" data-on={checked || undefined} className="mp-switch-track mp-switch-track--xs peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus" />
      {label}
    </label>
  );
}

/**
 * A colour, or none: a well that shows it and opens the device's own picker. What follows the well (a
 * way back to none) is `children`. The dot is the user's colour, not a part of the theme, so forced
 * colours leave it (and the hatch for none) as it is.
 */
export function PanelColor({ id, label, value, onChange, children }: { id: string; label: string; /** #rrggbb, or null for none */ value: string | null; onChange: (hex: string) => void; children?: ReactNode }) {
  return (
    <PanelRow label={label} htmlFor={id}>
      <span className="ip-field ip-field--xs relative grid w-[30px] shrink-0 cursor-pointer place-items-center overflow-hidden p-0 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus">
        <span aria-hidden="true" data-none={value == null || undefined} className="ip-well size-4 rounded-full border border-sand forced-color-adjust-none" style={value == null ? undefined : { background: value }} />
        <input id={id} type="color" value={value ?? "#ffffff"} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
      </span>
      {children}
    </PanelRow>
  );
}
