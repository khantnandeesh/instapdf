"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useRemembered } from "@/components/page-select/hooks";
import { MoreOptions } from "@/components/page-select/MoreOptions";
import { PageSetup } from "@/components/tool-flow/OptionFields";
import { PasteSources } from "@/components/tool-flow/PasteSource";
import { onIntent } from "@/components/tool-flow/intent";
import { sourceFiles } from "@/components/tool-flow/source-file";
import type { FlowContext } from "@/components/tool-flow/types";
import { Select } from "@/components/ui/Select";
import { pageSetupCopy as pageCopy } from "@/components/tool-flow/page-setup-copy";
import { flowTool } from "@/tools/registry";
import { HTML_ROW_OPTIONS } from "@/lib/jobs/html-row-options";
import { ServerConvertTool, type ServerConvertCopy } from "./ServerConvertTool";

// The file chooser lists what the registry lists, `.html` and `.htm`. A web address is a file to the flow
// too (spec §3.5), but one the address dialog made: the flow takes it by what made it (source-file.ts),
// never by an ending, so a `.url` shortcut picked or dropped is a wrong type like any other (spec §4.4).
const tool = flowTool("html-to-pdf");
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
// (html-sources.ts), asked for at the first press of either button, or at a paste on the page.
const loadSources = () => import("./html-sources");
const buttons = { code: "Paste HTML", address: "Web address" };

// Everything behind More options is one lazy part too (html-panel.tsx, spec §4.5): the panel, every
// field's list, words and check, and the job's options. Asked for at the flow's first sign of intent,
// with the job client. First load keeps the row's three selects.
const loadPanel = () => import("./html-panel");
type Panel = Awaited<ReturnType<typeof loadPanel>>;

type Row = keyof typeof HTML_ROW_OPTIONS;
// The page words are Image to PDF's: one set of names for a page size, an orientation and a margin.
const ROW_LABELS: Record<Row, [string, Record<string, string>]> = {
  size: [pageCopy.size, pageCopy.sizes],
  orientation: [pageCopy.orientation, pageCopy.orientations],
  margin: [pageCopy.margin, { none: pageCopy.margins["0"], small: pageCopy.margins["36"], large: pageCopy.margins["72"], custom: "Custom" }],
};
const ROWS = Object.keys(HTML_ROW_OPTIONS) as Row[];
const ROW_DEFAULTS: Record<string, string> = Object.fromEntries(ROWS.map((key) => [key, HTML_ROW_OPTIONS[key][0]]));
// What was remembered is text by name. The row's three are checked here; the rest is the panel's part's to
// read (`tidy` as it arrives, and its defaults for anything not set): their lists are not in first load.
const check = (stored: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(Object.entries(stored).filter((kv): kv is [string, string] => typeof kv[1] === "string" && (!(kv[0] in HTML_ROW_OPTIONS) || (HTML_ROW_OPTIONS[kv[0] as Row] as readonly string[]).includes(kv[1]))));
/** The file in the flow is a web address: the one file here that a source's dialog marks (source-file.ts). Pasted code is a file like a picked one. */
const fromAddress = (ctx: FlowContext) => !!ctx.files[0] && sourceFiles.has(ctx.files[0].source);

/**
 * HTML to PDF (spec f14-html-to-pdf.md): one HTML file, picked or pasted, is uploaded and printed to PDF
 * by Chromium on our server, on the page size, orientation and margin chosen here, with its print or its
 * screen styles, in pages or as one long page, laid out at the screen width chosen. Or one public web
 * address, which our server loads and prints, in the language asked for.
 */
export function HtmlToPdfTool() {
  const [opts, setOpts, optsLive] = useRemembered(tool.slug, ROW_DEFAULTS, check);
  const [panel, setPanel] = useState<Panel | null>(null);
  // A part that did not arrive is asked for again at the visitor's next move, so More options is not left busy for the visit.
  const [tries, setTries] = useState(0);
  useEffect(
    () =>
      onIntent(() =>
        void loadPanel().then((part) => {
          setPanel(part);
          const patch = part.tidy(optsLive.current);
          if (Object.keys(patch).length) setOpts(patch);
        }, () => setTries(tries + 1)),
      ),
    [optsLive, setOpts, tries],
  );
  const fields = (id: string, say: FlowContext["announce"]) => ({ id, opts, set: setOpts, say });
  const select = (key: Row): ReactNode => (
    <Select id={`h2p-row-${key}`} label={ROW_LABELS[key][0]} hideLabel value={opts[key]} options={HTML_ROW_OPTIONS[key].map((value) => ({ value, label: ROW_LABELS[key][1][value] }))} onChange={(value) => setOpts({ [key]: value })} />
  );
  return (
    <ServerConvertTool
      tool={tool}
      copy={copy}
      // Put together in the panel's part, from the options as they stand at the click: a run that starts before it is here waits for it.
      options={async ({ address }) => (await loadPanel()).jobOptions(optsLive.current, address)}
      canRun={() => panel?.problem(opts) ?? true}
      // The page's three fields in the row, in the shared order; every field, labelled, behind More options, the short ones in pairs.
      rowOptions={(ctx) => <PageSetup row size={select("size")} orientation={select("orientation")} margin={panel ? <panel.RowMargin {...fields("h2p-row", ctx.announce)} /> : select("margin")} />}
      // Until the panel's part is here a press on More options is kept (the trigger's busy look), and the dialog opens when it arrives.
      renderMore={(ctx) => (
        <MoreOptions
          changed={panel?.changed(opts, fromAddress(ctx)) ?? 0}
          disabled={ctx.disabled}
          pending={!panel}
          onReset={() => panel && setOpts(panel.fresh(fromAddress(ctx)))}
          content={{ extra: panel && <panel.Panel {...fields("h2p", ctx.announce)} address={fromAddress(ctx)} /> }}
        />
      )}
      pickerExtra={(add) => <PasteSources buttons={buttons} load={loadSources} onFile={add} />}
      sources={loadSources}
    />
  );
}
