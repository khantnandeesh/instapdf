"use client";
import "../ui/dialog.css";
import "./tool-flow.css";
import { useEffect, useRef, type ReactNode } from "react";
import { ActionSlot } from "./ActionSlot";

/**
 * Options and the action slot (F25 §3). One element, two places:
 *
 * - `layout="row"` (from 1024px, a file is in): the right part of the sticky top row, after the h1:
 *   the tool's compact one-row options after a 1px divider, More options (the one shared trigger,
 *   page-select/MoreOptions, which a tool hands over as `more`), Undo│Redo, then the action
 *   slot (status + primary, the pill, the error, Download) right-aligned in a box that never resizes.
 * - `layout="bar"` (below 1024px): today's strawberry-cream dock fixed to the bottom (F4/F5 P-3 rows).
 *   While fixed, its measured height goes to --ip-dock-actual so the pages and the footer stay clear.
 *
 * Options style themselves with the `dock-bar:` variant (globals.css): it covers both the row and the bar,
 * so every compact form renders unchanged in both.
 */
export function ControlDock({
  label,
  layout,
  optionsDisabled,
  options,
  slot,
  start,
  more,
  add,
  dimmed,
  bare,
  rowOptions,
}: {
  label: string;
  layout: "row" | "bar";
  optionsDisabled: boolean;
  options: ReactNode;
  /** What the action slot holds now (status + primary, the pill, the error or Download). */
  slot: ReactNode;
  /** Controls after More options and before the slot (F5 Undo│Redo, spec F4/F5 P-3). */
  start?: ReactNode;
  /** The More options trigger (page-select/MoreOptions; spec F4/F5 UI P-3, U3), after the options. */
  more?: ReactNode;
  /** The bar only: the picker of a tool with no tools of its own in the row over the pages, with one file or many (screen fit, eval G-9; one home, spec U5). */
  add?: ReactNode;
  /** Working (spec §6): the options dim to 0.45 and go inert. */
  dimmed?: boolean;
  /** The result (spec §7): the row shows no options, only the slot. */
  bare?: boolean;
  /**
   * The row only, from 1280 px: compact controls before More options, for a tool whose options all sit
   * behind More options below that (Merge's Contents page, the page setup of JPG to PDF and HTML to PDF; §3.4).
   */
  rowOptions?: ReactNode;
}) {
  const bar = layout === "bar";
  const inline = !bare && options != null && options !== false;
  const showStart = !bare && !!start;
  const showMore = !bare && (!!more || !!add);
  // The result in the bar (eval G-2, G-3): the parts that share the slot's row stay as invisible, inert
  // placeholders, so Download takes the primary's exact box and nothing in the bar moves (CLS 0). Rows the
  // slot does not share (the inline options) go; the bar's height change is not a shift (tool-flow.css
  // .ip-dock-anchor).
  const rawOptions = options != null && options !== false;
  const rawMore = !!more || !!add;
  const ghost = bar && !!bare && (rawMore || (!!start && !rawOptions));
  // The slot shares the row only from 390 px (below, it has its own row): a lone Undo│Redo, or More options with it.
  const ghostOnly = ghost && (!rawMore || !!start);
  const gStart = showStart || (ghost && !!start);
  const gMore = showMore || (ghost && rawMore);
  const both = gMore && gStart;
  const ghostProps = bare ? { "aria-hidden": true as const, inert: true } : {};
  const ghostCls = bare ? ` invisible${ghostOnly ? " max-[389px]:hidden" : ""}` : "";
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const measure = () => {
      // The bar is pinned by its fixed anchor (tool-flow.css .ip-dock-anchor); the row is in the flow.
      const fixed = el.dataset.ipDock === "bar";
      if (fixed) root.style.setProperty("--ip-dock-actual", `${el.offsetHeight}px`);
      else root.style.removeProperty("--ip-dock-actual");
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => {
      ro.disconnect();
      root.style.removeProperty("--ip-dock-actual");
    };
  }, [layout]);
  const dim = dimmed ? { "data-dim": "", inert: true } : {};
  const fieldset = (cls: string) => (
    <fieldset disabled={optionsDisabled} className={cls} data-testid="dock-options" {...dim}>
      <legend className="sr-only">{label}</legend>
      {/* No visible title (minimal text); kept for heading navigation. */}
      <h2 className="sr-only">Options</h2>
      {options}
    </fieldset>
  );
  if (!bar)
    return (
      <aside ref={ref} data-ip-dock="row" role="region" aria-label={label} className="ip-dock-row">
        {inline && fieldset("ip-dock-row__options ip-dimmable")}
        {!bare && rowOptions != null && (
          <fieldset disabled={optionsDisabled} className="ip-dock-row__options ip-dimmable max-xl:hidden" data-testid="dock-row-options" {...dim}>
            <legend className="sr-only">{label}</legend>
            {rowOptions}
          </fieldset>
        )}
        {showMore && (
          <div className="ip-dimmable flex shrink-0 items-center" data-testid="dock-more" {...dim}>
            {more}
          </div>
        )}
        {showStart && (
          <div className="ip-dimmable flex shrink-0 items-center" data-testid="dock-start" {...dim}>
            {start}
          </div>
        )}
        <ActionSlot>{slot}</ActionSlot>
      </aside>
    );

  return (
    // A zero-height anchor fixed to the bottom edge holds the bar, which a transform lifts by its own height:
    // nothing's top-left moves when the bar grows or shrinks (the options row leaving at the result), so
    // that is never a layout shift (eval G-2: CLS 0 through the swap; tool-flow.css).
    <div className="ip-dock-anchor">
      <aside
        ref={ref}
        data-ip-dock="bar"
        role="region"
        aria-label={label}
        // BerryPDF's strawberry-cream action tab at the bottom (EditorToolbar).
        className="ip-dock-bar rounded-t-[18px] bg-sand px-[15px] pt-3 pb-[calc(14px+env(safe-area-inset-bottom))] shadow-menu"
      >
        <div
          className={[
            "flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4",
            // With a More options trigger the inline options keep a row of their own up to 800 px: beside the
            // trigger, the picker and the primary there is no room for them before that (key checks F12 G-3).
            gMore && !both ? "max-[800px]:flex-row max-[800px]:flex-wrap max-[800px]:items-center max-[800px]:[&>[data-testid=dock-options]]:basis-full" : gStart ? "max-sm:flex-row max-sm:flex-wrap max-sm:items-center" : "",
          ].join(" ")}
        >
          {inline && fieldset(["min-w-0 ip-dimmable", showStart ? "flex-1" : "sm:flex-1"].join(" "))}
          {/* More options, then Undo│Redo: the row's order. */}
          {gMore && (
            <div className={`ip-dimmable flex shrink-0 items-center gap-2${ghostCls}`} data-testid={bare ? undefined : "dock-more"} {...dim} {...ghostProps}>
              {more}
              {add}
            </div>
          )}
          {gStart && (
            <div className={`ip-dimmable flex shrink-0 items-center${ghostCls}`} data-testid={bare ? undefined : "dock-start"} {...dim} {...ghostProps}>
              {start}
            </div>
          )}
          <div
            className={[
              "flex shrink-0 flex-col gap-2 sm:min-w-[200px]",
              // Below 640 px: beside More options or a lone Undo│Redo; under the options row when Undo│Redo shares it.
              // Beside More options and Undo│Redo together (Merge, JPG to PDF) only from 390 px: there the slot takes
              // the rest of the row from a zero basis, so the wider progress pill never wraps it to a new row (AC-632),
              // and the pill tightens to fit (layout.css, .ip-slot--beside); narrower, it has the row under them.
              both
                ? "ip-slot--beside max-sm:basis-full min-[390px]:max-sm:min-w-0 min-[390px]:max-sm:basis-0 min-[390px]:max-sm:flex-1"
                : gMore
                  ? "max-[800px]:min-w-0 max-[800px]:flex-1"
                  : gStart && !(ghost ? false : inline)
                    ? "max-sm:min-w-0 max-sm:flex-1"
                    : gStart
                      ? "max-sm:basis-full"
                      : "",
              inline ? "" : "sm:ms-auto",
            ].join(" ")}
            data-testid="dock-footer"
            data-room={ghost ? (ghostOnly ? "390" : "all") : undefined}
          >
            <ActionSlot>{slot}</ActionSlot>
          </div>
        </div>
      </aside>
    </div>
  );
}
