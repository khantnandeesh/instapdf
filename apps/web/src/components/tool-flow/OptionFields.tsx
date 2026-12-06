import type { ReactNode } from "react";
import { TextInput } from "../ui/TextInput";
import { cx } from "../ui/cx";

/**
 * A full-density tool's fields, laid out the two ways the shared flow shows them (F25 §3.4): `row` is
 * the compact line in the top row from 1280 px, each field one width; otherwise they stack, labelled,
 * behind Options. One layout for every tool with such fields (Image to PDF, HTML to PDF).
 */
export function OptionFields({ row, children }: { row?: boolean; children: ReactNode }) {
  return <div className={row ? "flex items-center gap-2 [&>div]:w-[164px]" : "flex flex-col gap-3.5"}>{children}</div>;
}

/** Two short fields side by side behind Options, so a tool with many options keeps its sheet on one screen. */
export function OptionPair({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-2.5">{children}</div>;
}

/**
 * What a millimetre field takes of the text typed into it, or null when it takes none of it: at most
 * `maxLength` characters, digits with a decimal point or comma, kept as typed; `whole` takes digits
 * only and writes them as the number they are ("05" is "5").
 */
export function typedMm(text: string, maxLength: number, whole?: boolean) {
  if (text.length > maxLength || !(whole ? /^\d*$/ : /^[\d.,]*$/).test(text)) return null;
  return whole && text ? String(Number(text)) : text;
}

/**
 * A length typed in millimetres, beside the choice it belongs to (Image to PDF's own page size, HTML to
 * PDF's own margin). `compact` is the row's field: narrow, centred, its label for screen readers only.
 * The field takes only what `typedMm` lets through; the tool keeps that text and says whether it is a
 * length it can use (`valid`).
 */
export function MmField({
  id,
  label,
  compact,
  value,
  valid,
  maxLength,
  whole,
  describedBy,
  onChange,
  className,
}: {
  id: string;
  label: string;
  compact: boolean;
  value: string;
  valid: boolean;
  maxLength: number;
  /** Whole millimetres only: the number pad without a decimal point. */
  whole?: boolean;
  describedBy?: string;
  onChange: (text: string) => void;
  className?: string;
}) {
  return (
    <TextInput
      id={id}
      label={label}
      hideLabel={compact}
      dense={compact}
      value={value}
      maxLength={maxLength}
      inputMode={whole ? "numeric" : "decimal"}
      invalid={!valid}
      describedBy={describedBy}
      onChange={(text) => {
        const taken = typedMm(text, maxLength, whole);
        if (taken !== null) onChange(taken);
      }}
      className={cx("min-w-0", className)}
    />
  );
}

/**
 * The slot of a choice that can ask for a length of the maker's own (`on`: Image to PDF's Custom page
 * size, HTML to PDF's Custom margin): its fields on one line (`children`, MmFields among them, described
 * by `<id>-range`), the unit after them where the tool gives one, and what the length may be (`range`).
 * In the row (`compact`) the range is for screen readers and the slot's tooltip says the unit; behind
 * Options it is a line under the fields, bold and red while the length is not `valid`. That line keeps
 * its place when no length is asked for, so the sheet never changes height.
 */
export function MmSlot({
  id,
  compact,
  on,
  valid,
  range,
  title,
  unit,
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
  children: ReactNode;
}) {
  return (
    <div>
      <div className="flex items-end gap-1" data-testid={on ? `${id}-custom` : undefined} title={compact && on ? title : undefined}>
        {children}
        {on && unit && <span className="pb-3 text-[13px] text-muted" aria-hidden="true">{unit}</span>}
        {on && compact && <span id={`${id}-range`} className="sr-only">{range}</span>}
      </div>
      {!compact && (
        <p id={on ? `${id}-range` : undefined} data-testid={`${id}-range`} className={cx("mt-1.5 min-h-5 text-[13px]", valid || !on ? "text-muted" : "font-semibold text-danger")}>
          {on ? range : ""}
        </p>
      )}
    </div>
  );
}
