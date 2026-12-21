import type { ReactNode } from "react";

/**
 * The fields of a tool whose options all sit behind More options, laid out the two ways the shared flow
 * shows them (F25 §3.4): `row` is the compact line in the top row from 1280 px, each field one width;
 * otherwise they stack, labelled, behind More options. One layout for every tool with such fields
 * (Image to PDF, HTML to PDF).
 */
export function OptionFields({ row, columns, children }: { row?: boolean; /** Behind More options the fields are `OptionColumn`s: tighter rows in the sheet, two columns in the popover. */ columns?: boolean; children: ReactNode }) {
  return <div className={row ? "flex min-w-0 items-center gap-2 [&>div]:w-[164px]" : columns ? "flex flex-col gap-2 in-[.ip-popover]:grid in-[.ip-popover]:grid-cols-2 in-[.ip-popover]:gap-x-5 in-[.ip-popover]:gap-y-3.5" : "flex flex-col gap-3.5"}>{children}</div>;
}

/**
 * One column of a tool with many options (`OptionFields columns`): in the phone's sheet its rows stack
 * with the rest, and in the desktop's popover, which is wide for them (layout.css), the columns sit side
 * by side, so every option shows without scrolling in both. `full`: what follows the columns, across both.
 */
export function OptionColumn({ full, children }: { full?: boolean; children: ReactNode }) {
  return <div className={full ? "in-[.ip-popover]:col-span-2" : "ip-option-col contents in-[.ip-popover]:flex in-[.ip-popover]:flex-col in-[.ip-popover]:gap-3.5"}>{children}</div>;
}

/** Two short fields side by side behind More options, so a tool with many options keeps its sheet on one screen. `lead`: the first holds more than a select (a length beside it) and gets the wider share. */
export function OptionPair({ lead, children }: { lead?: boolean; children: ReactNode }) {
  return <div className={`grid gap-2.5 ${lead ? "grid-cols-[3fr_2fr]" : "grid-cols-2"}`}>{children}</div>;
}

/**
 * The page a tool makes (JPG to PDF, HTML to PDF): its size, its orientation and its margin, always in
 * that order, under the same names (spec U3). `row`: the compact line in the top row from 1280 px, with
 * "Page" in front to say what the three bare values are; otherwise the three labelled fields behind More
 * options, the first two side by side when `pair`.
 */
export function PageSetup({ row, pair, size, orientation, margin }: { row?: boolean; pair?: boolean; size: ReactNode; orientation: ReactNode; margin: ReactNode }) {
  if (row)
    return (
      <div role="group" aria-label={PAGE} className="flex min-w-0 items-center gap-3" data-page-setup="" data-testid="page-setup">
        <span aria-hidden="true" className="text-sm font-semibold whitespace-nowrap text-ink">
          {PAGE}
        </span>
        <OptionFields row>
          {size}
          {orientation}
          {margin}
        </OptionFields>
      </div>
    );
  return (
    <>
      {pair ? (
        <OptionPair>
          {size}
          {orientation}
        </OptionPair>
      ) : (
        <>
          {size}
          {orientation}
        </>
      )}
      {margin}
    </>
  );
}
const PAGE = "Page";
