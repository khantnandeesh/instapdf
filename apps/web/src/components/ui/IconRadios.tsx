"use client";
import { useRef, type ReactNode } from "react";
import { IconButton } from "./IconButton";
import { radioKey } from "./SegmentedControl";
import { cx } from "./cx";

export type IconRadioOption<T extends string> = { value: T; label: string; icon: ReactNode };

/**
 * Choose one, where a toolbar has room for icons only: a radio group of the small quiet icon
 * button, the chosen one in the switched-on pair. The keys are SegmentedControl's (one tab stop;
 * the arrows, Home and End move and choose). An option's `label` is its name and its tooltip
 * (`data-tip`: the page mounts a `TipLayer`). In a row of icon buttons the row carries
 * `ip-icon-row`; a group standing alone takes it through `className`.
 */
export function IconRadios<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: IconRadioOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const chosen = options.findIndex((o) => o.value === value);
  // With nothing chosen (a selection of mixed kinds) the first option is the tab stop.
  const stop = Math.max(0, chosen);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cx("inline-flex items-center gap-0.5", className)}
      onKeyDown={(e) => {
        const next = radioKey(e.key, stop, options.length);
        if (next < 0) return;
        e.preventDefault();
        onChange(options[next].value);
        refs.current[next]?.focus();
      }}
    >
      {options.map((o, i) => (
        <IconButton
          key={o.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          role="radio"
          aria-checked={i === chosen}
          tabIndex={i === stop ? 0 : -1}
          size="sm"
          label={o.label}
          icon={o.icon}
          tooltip={false}
          data-tip={o.label}
          onClick={() => onChange(o.value)}
        />
      ))}
    </div>
  );
}
