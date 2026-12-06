"use client";
import type { ReactNode } from "react";
import { useRemembered } from "@/components/page-select/hooks";
import { MmField, MmSlot, OptionFields, OptionPair } from "@/components/tool-flow/OptionFields";
import { PasteSource, PasteSources } from "@/components/tool-flow/PasteSource";
import { Select } from "@/components/ui/Select";
import { fromImageCopy as pageCopy } from "@/tools/from-image/copy";
import { mergeCopy } from "@/tools/merge/copy";
import { flowTool } from "@/tools/registry";
import { HTML_PAGE_DEFAULTS, HTML_PAGE_OPTIONS, type HtmlPageOptions } from "./html-options";
import { ServerConvertTool, type ServerConvertCopy } from "./ServerConvertTool";

const entry = flowTool("html-to-pdf");
// A web address is a `.url` file to the flow (spec §3.5), so the flow takes that ending beside the ones the
// registry lists. The registry's list stays what the server takes as an upload. Only the address dialog's
// own file is an address: a `.url` shortcut picked or dropped from a desktop is turned away as a wrong type
// (server-process.ts `filesComing`). The ending is written out here: `ADDRESS_FILE_EXTENSION`
// (lib/net/public-address.ts) is in the dialog's lazy part, and a test holds the two together.
const tool = { ...entry, flow: { ...entry.flow, accept: { ...entry.flow.accept, extensions: [...entry.flow.accept.extensions, ".url"] } } };
export { tool as htmlToPdfTool };
const MB = Math.round(tool.flow.maxFileBytes / 1024 / 1024);

const copy: ServerConvertCopy = {
  pickerButton: "Choose HTML file",
  pickerHint: "or drop an HTML file here",
  limits: `One HTML file, up to ${MB} MB, or a public web address`,
  limitsFull: `One HTML file (.html or .htm) or pasted HTML code, up to ${MB} MB, or a public web address. Pictures and styles must be inside a file or pasted code`,
  statusEmpty: "Add an HTML file or a web address to start",
  errorType: (name: string) => `${name} isn't an HTML file, so it was skipped. This tool accepts .html and .htm files.`,
};

// The two other ways in (spec §1, §3.5): their dialog, their checks and their words are one lazy part
// (html-sources.ts), asked for at the first press of either button. A web address is a `.url` file to the flow.
const loadSources = () => import("./html-sources");
const buttons = { code: "Paste HTML", address: "Web address" };

const words = {
  customMargin: "Custom",
  marginMm: "Margin in millimetres",
  marginRange: "A whole number from 0 to 50",
  marginNeeds: "Margin from 0 to 50 mm",
  styles: "Styles",
  print: "Print",
  screen: "Screen",
  pages: "Pages",
  paged: "Paged",
  long: "One long page",
};

type Chosen = "size" | "orientation" | "margin" | "styles" | "pages";
// The page words are Image to PDF's: one set of names for a page size, an orientation and a margin.
const CHOICE_LABELS: Record<Chosen, Record<string, string>> = {
  size: pageCopy.sizes,
  orientation: pageCopy.orientations,
  margin: { none: pageCopy.margins["0"], small: pageCopy.margins["36"], large: pageCopy.margins["72"], custom: words.customMargin },
  styles: { print: words.print, screen: words.screen },
  pages: { paged: words.paged, long: words.long },
} satisfies { [K in Chosen]: Record<HtmlPageOptions[K], string> };
const LABELS: Record<Chosen, string> = { size: pageCopy.size, orientation: pageCopy.orientation, margin: pageCopy.margin, styles: words.styles, pages: words.pages };
const CHOSEN = Object.keys(LABELS) as Chosen[];
const choices = (key: Chosen) => (HTML_PAGE_OPTIONS[key] as readonly string[]).map((value) => ({ value, label: CHOICE_LABELS[key][value] }));
const KEYS = Object.keys(HTML_PAGE_OPTIONS) as (keyof HtmlPageOptions)[];
const listed = (key: keyof HtmlPageOptions, value: unknown) => (HTML_PAGE_OPTIONS[key] as readonly unknown[]).includes(value);
const check = (stored: Record<string, unknown>): Partial<HtmlPageOptions> => Object.fromEntries(KEYS.filter((key) => listed(key, stored[key])).map((key) => [key, stored[key]]));

/**
 * HTML to PDF (spec f14-html-to-pdf.md): one HTML file, picked or pasted, is uploaded and printed to PDF
 * by Chromium on our server, on the page size, orientation and margin chosen here, with its print or its
 * screen styles, in pages or as one long page. Or one public web address, which our server loads and prints.
 */
export function HtmlToPdfTool() {
  const [opts, setOpts, optsLive] = useRemembered(tool.slug, HTML_PAGE_DEFAULTS, check);
  const changed = CHOSEN.filter((key) => opts[key] !== HTML_PAGE_DEFAULTS[key]).length;
  const custom = opts.margin === "custom";
  const mmOk = listed("marginMm", opts.marginMm);
  const select = (id: string, compact: boolean, key: Chosen): ReactNode => (
    <Select id={`${id}-${key}`} label={LABELS[key]} hideLabel={compact} value={opts[key] as string} options={choices(key)} onChange={(value) => setOpts({ [key]: value } as Partial<HtmlPageOptions>)} />
  );
  // The margin's slot: its select, and beside it the millimetres of a margin of the maker's own (whole
  // ones, written as the job API lists them: MmField's `whole`). The row has no room for the unit beside
  // the number: it is in the field's name and the slot's tooltip.
  const margin = (id: string, compact: boolean) => (
    <MmSlot id={id} compact={compact} on={custom} valid={mmOk} range={words.marginRange} title={words.marginMm} unit={!compact && pageCopy.customUnit}>
      <div className="min-w-0 flex-1">{select(id, compact, "margin")}</div>
      {custom && <MmField id={`${id}-marginMm`} label={words.marginMm} compact value={opts.marginMm} valid={mmOk} maxLength={2} whole describedBy={`${id}-range`} onChange={(marginMm) => setOpts({ marginMm })} className="w-11 shrink-0" />}
    </MmSlot>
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
      pickerExtra={(add) => (
        <PasteSources>
          <PasteSource button={buttons.code} source="code" load={loadSources} onFile={add} />
          <PasteSource button={buttons.address} source="address" load={loadSources} onFile={add} />
        </PasteSources>
      )}
      sources={loadSources}
    />
  );
}
