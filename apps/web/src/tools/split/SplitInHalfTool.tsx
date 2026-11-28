"use client";
import { useRemembered } from "@/components/page-select/hooks";
import { MoreOptions } from "@/components/page-select/MoreOptions";
import type { LoadedFile } from "@/components/tool-flow/types";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Slider } from "@/components/ui/Slider";
import { CUT_MAX, CUT_MIN, cutAt, HALF_DEFAULTS, oddPages, type HalfDirection, type HalfOptions } from "@/lib/pdf/split-half-options";
import { runInWorker } from "@/lib/pdf/worker-client";
import { flowTool } from "@/tools/registry";
import { PickPagesFlow } from "@/tools/to-image/PickPagesFlow";
import { splitHalfCopy as c } from "./copy";

const tool = flowTool("split-pdf-in-half");

const DIRECTIONS: { value: HalfDirection; label: string }[] = [
  { value: "auto", label: c.auto },
  { value: "sideBySide", label: c.sideBySide },
  { value: "topBottom", label: c.topBottom },
];
// The cut line is not remembered: it belongs to the scan at hand.
const check = (s: Record<string, unknown>): Partial<HalfOptions> => ({
  ...(DIRECTIONS.some((d) => d.value === s.direction) ? { direction: s.direction as HalfDirection } : {}),
  ...(typeof s.rightToLeft === "boolean" ? { rightToLeft: s.rightToLeft } : {}),
  ...(typeof s.booklet === "boolean" ? { booklet: s.booklet } : {}),
  ...(typeof s.wholeOdd === "boolean" ? { wholeOdd: s.wholeOdd } : {}),
});

/** A file's pages that stay whole by themselves: another shape than most, when no page is picked. */
const wholeIn = (file: LoadedFile, all: boolean, o: HalfOptions) => (all && o.wholeOdd && file.pages ? oddPages(file.pages, o.direction) : []);

/**
 * Split in half (spec F7 §4): two-page scans become single pages. The shared pick-pages flow: click
 * the pages to cut, or pick none to cut them all but the pages of another shape (a cover, a fold-out).
 * Every page to be cut shows the cut line, which More options can move off the middle.
 */
export function SplitInHalfTool() {
  const [opts, setOpts, optsLive] = useRemembered(tool.slug, HALF_DEFAULTS, check);
  const at = cutAt(opts.at);
  const percent = Math.round(at * 100);
  return (
    <PickPagesFlow
      tool={tool}
      verb="cut in half"
      gridHint={opts.wholeOdd ? c.gridHintWhole : c.gridHint}
      primaryLabel={c.primary}
      whole={(ready) => ready.files.reduce((k, f) => k + wholeIn(f, ready.all, opts).length, 0)}
      decorate={(applies, { file, index, all }) => {
        const size = file.pages?.[index];
        const cut = applies && !wholeIn(file, all, opts).includes(index);
        if (!cut || !size) return { label: c.tileWhole(index + 1, file.pageCount) };
        const across = opts.direction === "sideBySide" || (opts.direction === "auto" && size.width >= size.height);
        return {
          label: c.tileCut(index + 1, file.pageCount),
          overlay: <span aria-hidden="true" data-testid="half-line" data-across={across || undefined} className="ip-cut-line" style={across ? { left: `${percent}%` } : { top: `${percent}%` }} />,
        };
      }}
      run={async (sources, signal, onProgress) => {
        const out = await runInWorker(
          {
            kind: "splitHalf",
            zipName: tool.flow.outputName?.(sources.map((s) => s.name)) ?? "",
            options: { ...optsLive.current, at: cutAt(optsLive.current.at) },
            files: sources.map((s) => ({ name: s.name, source: s.source, password: s.password, cut: s.pages, all: s.all })),
          },
          { signal, onProgress },
        );
        return { name: out.name, type: out.type, blob: out.blob, size: out.blob.size, pageCount: out.pageCount, entries: out.entries, wasEncrypted: out.wasEncrypted, warnings: out.warnings };
      }}
      renderMore={(ctx) => (
        <MoreOptions
          changed={(opts.rightToLeft ? 1 : 0) + (opts.booklet ? 1 : 0) + (opts.wholeOdd ? 0 : 1) + (percent === 50 ? 0 : 1)}
          disabled={ctx.disabled}
          content={{
            toggles: [
              { id: "whole", label: c.whole, value: opts.wholeOdd, onChange: (wholeOdd) => setOpts({ wholeOdd }) },
              { id: "rtl", label: c.rightToLeft, value: opts.rightToLeft, onChange: (rightToLeft) => setOpts({ rightToLeft }) },
              { id: "booklet", label: c.booklet, value: opts.booklet, onChange: (booklet) => setOpts({ booklet }) },
            ],
            extra: (
              <div className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-semibold text-ink">{c.cutAt}</span>
                  <span className="text-muted tabular-nums" data-testid="cut-at">
                    {opts.direction === "auto" ? c.cutAtAuto(percent) : c.cutAtValue(percent, opts.direction === "sideBySide")}
                  </span>
                </div>
                <Slider wide label={c.cutAt} min={CUT_MIN * 100} max={CUT_MAX * 100} step={1} value={percent} valueText={(v) => (opts.direction === "auto" ? c.cutAtAuto(v) : c.cutAtValue(v, opts.direction === "sideBySide"))} onChange={(v) => setOpts({ at: v / 100 })} />
              </div>
            ),
          }}
        />
      )}
      renderOptions={() => <SegmentedControl look="tabs" label={c.direction} value={opts.direction} options={DIRECTIONS} onChange={(direction) => setOpts({ direction })} className="shrink-0" />}
    />
  );
}
