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
  return <div className="grid grid-cols-2 gap-2">{children}</div>;
}

/**
 * A length typed in millimetres, beside the choice it belongs to (Image to PDF's own page size, HTML to
 * PDF's own margin). `compact` is the row's field: narrow, centred, its label for screen readers only.
 * The tool keeps the text as typed and says whether it is a length it can use (`valid`).
 */
export function MmField({ id, label, compact, value, valid, maxLength, whole, describedBy, onChange, className }: { id: string; label: string; compact: boolean; value: string; valid: boolean; maxLength: number; /** Whole millimetres only: the number pad without a decimal point. */ whole?: boolean; describedBy?: string; onChange: (text: string) => void; className?: string }) {
  return <TextInput id={id} label={label} hideLabel={compact} value={value} maxLength={maxLength} inputMode={whole ? "numeric" : "decimal"} invalid={!valid} describedBy={describedBy} onChange={onChange} className={cx("min-w-0", compact && "[&_input]:px-1.5 [&_input]:text-center [&_input]:text-[14px]", className)} />;
}
