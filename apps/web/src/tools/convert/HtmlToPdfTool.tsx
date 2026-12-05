"use client";
import { useRemembered } from "@/components/page-select/hooks";
import { OptionFields } from "@/components/tool-flow/OptionFields";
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
  limitsFull: `One HTML file (.html or .htm), up to ${MB} MB. Pictures and styles must be inside the file`,
  statusEmpty: "Add an HTML file to start",
  errorType: (name: string) => `${name} isn't an HTML file, so it was skipped. This tool accepts .html and .htm files.`,
};

// The page words are Image to PDF's: one set of names for a page size, an orientation and a margin.
const MARGIN_LABELS: Record<HtmlPageOptions["margin"], string> = { none: pageCopy.margins["0"], small: pageCopy.margins["36"], large: pageCopy.margins["72"] };
const CHOICES = {
  size: HTML_PAGE_OPTIONS.size.map((value) => ({ value, label: pageCopy.sizes[value] })),
  orientation: HTML_PAGE_OPTIONS.orientation.map((value) => ({ value, label: pageCopy.orientations[value] })),
  margin: HTML_PAGE_OPTIONS.margin.map((value) => ({ value, label: MARGIN_LABELS[value] })),
};
const LABELS = { size: pageCopy.size, orientation: pageCopy.orientation, margin: pageCopy.margin };
const KEYS = Object.keys(HTML_PAGE_OPTIONS) as (keyof HtmlPageOptions)[];
const check = (stored: Record<string, unknown>): Partial<HtmlPageOptions> =>
  Object.fromEntries(KEYS.filter((key) => (HTML_PAGE_OPTIONS[key] as readonly unknown[]).includes(stored[key])).map((key) => [key, stored[key]]));

/**
 * HTML to PDF (spec f14-html-to-pdf.md): one HTML file is uploaded and printed to PDF by Chromium on
 * our server, on the page size, orientation and margin chosen here.
 */
export function HtmlToPdfTool() {
  const [opts, setOpts, optsLive] = useRemembered(tool.slug, HTML_PAGE_DEFAULTS, check);
  const changed = KEYS.filter((key) => opts[key] !== HTML_PAGE_DEFAULTS[key]).length;
  // The same three fields twice (OptionFields): compact in the row, labelled behind Options.
  const selects = (id: string, compact: boolean) =>
    KEYS.map((key) => <Select key={key} id={`${id}-${key}`} label={LABELS[key]} hideLabel={compact} value={opts[key]} options={CHOICES[key]} onChange={(value) => setOpts({ [key]: value } as Partial<HtmlPageOptions>)} />);
  return (
    <ServerConvertTool
      tool={tool}
      copy={copy}
      options={() => ({ ...optsLive.current })}
      optionsBadge={changed ? mergeCopy.changed(changed) : undefined}
      rowOptions={() => <OptionFields row>{selects("h2p-row", true)}</OptionFields>}
      renderOptions={() => <OptionFields>{selects("h2p", false)}</OptionFields>}
    />
  );
}
