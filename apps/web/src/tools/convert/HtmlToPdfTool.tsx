"use client";
import type { ReactNode } from "react";
import { useRemembered } from "@/components/page-select/hooks";
import { MmField, OptionFields, OptionPair } from "@/components/tool-flow/OptionFields";
import { PasteSource, type PasteWords } from "@/components/tool-flow/PasteSource";
import { Select } from "@/components/ui/Select";
import { fromImageCopy as pageCopy } from "@/tools/from-image/copy";
import { mergeCopy } from "@/tools/merge/copy";
import { flowTool } from "@/tools/registry";
import { HTML_PAGE_DEFAULTS, HTML_PAGE_OPTIONS, type HtmlPageOptions } from "./html-options";
import { ServerConvertTool, type ServerConvertCopy } from "./ServerConvertTool";

const tool = flowTool("html-to-pdf");
const MB = Math.round(tool.flow.maxFileBytes / 1024 / 1024);

const copy: ServerConvertCopy = {
  pickerButton: "Choose HTML file",
  pickerHint: "or drop an HTML file here",
  limits: `One HTML file, up to ${MB} MB`,
  limitsFull: `One HTML file (.html or .htm) or pasted HTML code, up to ${MB} MB. Pictures and styles must be inside the file`,
  statusEmpty: "Add an HTML file to start",
  errorType: (name: string) => `${name} isn't an HTML file, so it was skipped. This tool accepts .html and .htm files.`,
};

/** Pasted code is a file from here on (spec §1): the same limits, the same upload, and `pasted.pdf` comes back. */
const paste: PasteWords = {
  button: "Paste HTML",
  title: "Paste HTML",
  label: "HTML code",
  placeholder: "<!doctype html>…",
  hint: "Added as pasted.html. Nothing is sent until you select Convert to PDF.",
  empty: "Paste or type some HTML first.",
  confirm: "Add HTML",
  fileName: "pasted.html",
  type: "text/html",
};

const words = {
  customMargin: "Custom",
  marginMm: "Margin in millimetres",
  marginRange: "A whole number from 0 to 50",
  marginNeeds: "Margin from 0 to 50 mm",
  styles: "Styles",
  pages: "Pages",
};

type Chosen = "size" | "orientation" | "margin" | "styles" | "pages";
// The page words are Image to PDF's: one set of names for a page size, an orientation and a margin.
const CHOICE_LABELS: Record<Chosen, Record<string, string>> = {
  size: pageCopy.sizes,
  orientation: pageCopy.orientations,
  margin: { none: pageCopy.margins["0"], small: pageCopy.margins["36"], large: pageCopy.margins["72"], custom: words.customMargin },
  styles: { print: "Print", screen: "Screen" },
  pages: { paged: "Paged", long: "One long page" },
} satisfies { [K in Chosen]: Record<HtmlPageOptions[K], string> };
const LABELS: Record<Chosen, string> = { size: pageCopy.size, orientation: pageCopy.orientation, margin: pageCopy.margin, styles: words.styles, pages: words.pages };
const CHOSEN = Object.keys(LABELS) as Chosen[];
const choices = (key: Chosen) => (HTML_PAGE_OPTIONS[key] as readonly string[]).map((value) => ({ value, label: CHOICE_LABELS[key][value] }));
const KEYS = Object.keys(HTML_PAGE_OPTIONS) as (keyof HtmlPageOptions)[];
const listed = (key: keyof HtmlPageOptions, value: unknown) => (HTML_PAGE_OPTIONS[key] as readonly unknown[]).includes(value);
const check = (stored: Record<string, unknown>): Partial<HtmlPageOptions> => Object.fromEntries(KEYS.filter((key) => listed(key, stored[key])).map((key) => [key, stored[key]]));
/** The millimetres as typed: up to two digits, written as the list has them ("05" is "5"). Null for anything else. */
const typedMm = (text: string) => (/^\d{0,2}$/.test(text) ? text && String(Number(text)) : null);

/**
 * HTML to PDF (spec f14-html-to-pdf.md): one HTML file, picked or pasted, is uploaded and printed to PDF
 * by Chromium on our server, on the page size, orientation and margin chosen here, with its print or its
 * screen styles, in pages or as one long page.
 */
export function HtmlToPdfTool() {
  const [opts, setOpts, optsLive] = useRemembered(tool.slug, HTML_PAGE_DEFAULTS, check);
  const changed = CHOSEN.filter((key) => opts[key] !== HTML_PAGE_DEFAULTS[key]).length;
  const custom = opts.margin === "custom";
  const mmOk = listed("marginMm", opts.marginMm);
  const select = (id: string, compact: boolean, key: Chosen): ReactNode => (
    <Select id={`${id}-${key}`} label={LABELS[key]} hideLabel={compact} value={opts[key] as string} options={choices(key)} onChange={(value) => setOpts({ [key]: value } as Partial<HtmlPageOptions>)} />
  );
  // The margin's slot: its select, and beside it the millimetres of a margin of the maker's own. In the
  // sheet a line under it says what the number may be, in red when it is not; the line keeps its place
  // for every margin, so the sheet never changes height (as Image to PDF's own page size).
  // The row has no room for the unit beside the number: it is in the field's name and the slot's tooltip.
  const margin = (id: string, compact: boolean) => (
    <div>
      <div className="flex items-end gap-1" title={compact && custom ? words.marginMm : undefined}>
        <div className="min-w-0 flex-1">{select(id, compact, "margin")}</div>
        {custom && <MmField id={`${id}-marginMm`} label={words.marginMm} compact value={opts.marginMm} valid={mmOk} maxLength={2} whole describedBy={`${id}-range`} onChange={(text) => typedMm(text) !== null && setOpts({ marginMm: typedMm(text)! })} className="w-10 shrink-0" />}
        {custom && !compact && <span className="pb-3 text-[13px] text-muted" aria-hidden="true">{pageCopy.customUnit}</span>}
        {custom && compact && <span id={`${id}-range`} className="sr-only">{words.marginRange}</span>}
      </div>
      {!compact && (
        <p id={custom ? `${id}-range` : undefined} data-testid="h2p-range" className={`mt-1.5 min-h-5 text-[13px] ${mmOk || !custom ? "text-muted" : "font-semibold text-danger"}`}>
          {custom ? words.marginRange : ""}
        </p>
      )}
    </div>
  );
  return (
    <ServerConvertTool
      tool={tool}
      copy={copy}
      // Every option with a value the job API lists: a margin not finished typing is not sent in place of the default.
      options={() => ({ ...optsLive.current, ...(listed("marginMm", optsLive.current.marginMm) ? {} : { marginMm: HTML_PAGE_DEFAULTS.marginMm }) })}
      canRun={() => (!custom || mmOk ? true : words.marginNeeds)}
      optionsBadge={changed ? mergeCopy.changed(changed) : undefined}
      // The page's three fields in the row; all five, labelled, behind Options, the short ones in pairs.
      rowOptions={() => (
        <OptionFields row>
          {select("h2p-row", true, "size")}
          {select("h2p-row", true, "orientation")}
          {margin("h2p-row", true)}
        </OptionFields>
      )}
      moreOptions
      renderOptions={() => (
        <OptionFields>
          <OptionPair>
            {select("h2p", false, "size")}
            {select("h2p", false, "orientation")}
          </OptionPair>
          {margin("h2p", false)}
          <OptionPair>
            {select("h2p", false, "styles")}
            {select("h2p", false, "pages")}
          </OptionPair>
        </OptionFields>
      )}
      pickerExtra={(add) => <PasteSource words={paste} onFile={add} />}
    />
  );
}
