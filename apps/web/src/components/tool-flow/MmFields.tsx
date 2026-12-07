import { useRef, type ReactNode } from "react";
import { typedLength } from "@/lib/units/length-text";
import { TextInput } from "../ui/TextInput";
import { cx } from "../ui/cx";
import { shakeElement } from "../ui/shake";

// The parts of a typed length beside a choice. Apart from OptionFields.tsx, so a tool whose lengths are
// behind a lazy part (HTML to PDF) does not carry them in its first load.

/**
 * A length typed beside the choice it belongs to (Image to PDF's own page size, HTML to PDF's own
 * margin and screen width). `compact` is the row's field: narrow, centred, its label for screen readers
 * only. What it takes of the text typed is the one rule of `lib/units/length-text.ts`: digits and one
 * dot or comma, kept as typed. A key it does not take changes nothing: the field shakes (ui/shake.ts)
 * and tells the tool (`onRefused`, which reads the range out). The tool keeps the text and says whether
 * it is a length it can use (`valid`).
 */
export function MmField({
  id,
  label,
  compact,
  value,
  valid,
  maxLength,
  decimals = 2,
  describedBy,
  onChange,
  onRefused,
  className,
}: {
  id: string;
  label: string;
  compact: boolean;
  value: string;
  valid: boolean;
  maxLength: number;
  /** How many decimals the unit takes; 0 is whole numbers only (the number pad without a separator). */
  decimals?: number;
  describedBy?: string;
  onChange: (text: string) => void;
  onRefused?: () => void;
  className?: string;
}) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <TextInput
      ref={field}
      id={id}
      label={label}
      hideLabel={compact}
      dense={compact}
      value={value}
      inputMode={decimals ? "decimal" : "numeric"}
      invalid={!valid}
      describedBy={describedBy}
      // The input's own limit stays the shared field's: a browser cuts a long paste short without a word, and the rule refuses it whole.
      onChange={(text) => {
        if (typedLength(text, maxLength, decimals) !== null) return onChange(text);
        shakeElement(field.current);
        onRefused?.();
      }}
      className={cx("min-w-0", className)}
    />
  );
}

/**
 * What a length may be, as a line under its field: bold and red while the length is not `valid`. It keeps
 * its place when no length is asked for (`on` false), so a sheet never changes height. `inline`: at the
 * end of the label's line instead, in a `relative` slot, where a sheet has no line to spare.
 */
export function MmRange({ id, on, valid, range, inline }: { id: string; on: boolean; valid: boolean; range: string; inline?: boolean }) {
  return (
    <p id={on ? `${id}-range` : undefined} data-testid={`${id}-range`} className={cx("text-[13px]", inline ? "absolute end-0 top-0 leading-5" : "mt-1 min-h-5", valid || !on ? "text-muted" : "font-semibold text-danger")}>
      {on ? range : ""}
    </p>
  );
}

/**
 * The slot of a choice that can ask for a length of the maker's own (`on`: Image to PDF's Custom page
 * size, HTML to PDF's Custom margin and screen width): its fields on one line (`children`, MmFields among
 * them, described by `<id>-range`), the unit after them where the tool gives one, and what the length may
 * be (`range`, an `MmRange`; `inline` puts it on the label's line). In the row (`compact`) the range is
 * for screen readers and the slot's tooltip says the unit. A label in the slot stays on one line: it
 * stands over the first field only, and the rest of its line is free.
 */
export function MmSlot({
  id,
  compact,
  on,
  valid,
  range,
  title,
  unit,
  inline,
  children,
}: {
  id: string;
  compact: boolean;
  on: boolean;
  valid: boolean;
  range: string;
  /** The row's tooltip: the unit, which the row has no label to say. */
  title: string;
  /** The unit drawn after the fields, where their labels do not say it. */
  unit?: string | false;
  inline?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="relative min-w-0">
      <div className="flex items-end gap-1 [&_label]:whitespace-nowrap" data-testid={on ? `${id}-custom` : undefined} title={compact && on ? title : undefined}>
        {children}
        {on && unit && <span className="pb-3 text-[13px] text-muted" aria-hidden="true">{unit}</span>}
        {on && compact && <span id={`${id}-range`} className="sr-only">{range}</span>}
      </div>
      {!compact && <MmRange id={id} on={on} valid={valid} range={range} inline={inline} />}
    </div>
  );
}
