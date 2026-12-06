import { forwardRef } from "react";
import { cx } from "./cx";

/**
 * BerryPDF text area: several lines of free text in the shared field look (`ip-field`), TextInput's
 * taller sibling. The label is always there for screen readers; `hideLabel` keeps it out of sight where
 * a dialog's title already says it. `code` takes what is typed as written: no spelling marks, no
 * automatic capitals or corrections (the design system has one typeface, so code is set in it too).
 */
export const TextArea = forwardRef<
  HTMLTextAreaElement,
  {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    hideLabel?: boolean;
    code?: boolean;
    /** What is typed is not usable (the reason is said beside the field). */
    invalid?: boolean;
    /** The id of the text that says what the field takes. */
    describedBy?: string;
    /** Ctrl or Cmd with Enter: the form's main action, from the keyboard. */
    onSubmit?: () => void;
    /** On the field's box, as TextInput's: a height given here is the text box's (the label is above it). */
    className?: string;
  }
>(function TextArea({ id, label, value, onChange, placeholder, hideLabel, code, invalid, describedBy, onSubmit, className }, ref) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : "text-sm font-semibold text-ink"}>
        {label}
      </label>
      <textarea
        ref={ref}
        id={id}
        value={value}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        spellCheck={code ? false : undefined}
        autoCapitalize={code ? "off" : undefined}
        autoCorrect={code ? "off" : undefined}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && onSubmit) {
            e.preventDefault();
            onSubmit();
          }
        }}
        className="ip-field min-h-0 w-full min-w-0 flex-1 resize-none px-3.5 py-2.5"
      />
    </div>
  );
});
