import type { Ref } from "react";
import { cx } from "./cx";

/**
 * BerryPDF text input: one line of free text in the shared field look (`ip-field`, 44px). The label is
 * always there for screen readers; `hideLabel` keeps it out of sight where a step heading already says it.
 * `type="url"` with `inputMode="url"` is a web address: a phone offers its address keyboard.
 */
export function TextInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  hideLabel,
  disabled,
  maxLength = 200,
  onEnter,
  className,
  inputMode,
  invalid,
  describedBy,
  dense,
  type = "text",
  ref,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hideLabel?: boolean;
  disabled?: boolean;
  maxLength?: number;
  onEnter?: () => void;
  className?: string;
  /** The on-screen keyboard to offer ("numeric" for a page number). */
  inputMode?: "text" | "numeric" | "decimal" | "url";
  /** What is typed is not usable (the reason is said beside the field). */
  invalid?: boolean;
  /** The id of the text that says what the field takes. */
  describedBy?: string;
  /** A short value in a narrow field (a number beside a select): tight padding, centred, 14px. */
  dense?: boolean;
  type?: "text" | "url";
  /** The input itself (a dialog's first focus). */
  ref?: Ref<HTMLInputElement>;
}) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : "text-sm font-semibold text-ink"}>
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        maxLength={maxLength}
        inputMode={inputMode}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onEnter) onEnter();
        }}
        className={`ip-field h-11 w-full min-w-0 ${dense ? "px-1.5 text-center text-sm" : "px-3.5 text-[15px]"}`}
      />
    </div>
  );
}
