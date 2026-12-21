"use client";
import { useId } from "react";
import { useRemembered } from "@/components/page-select/hooks";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { isPaper, marginsFrom, PAPERS, SIDES, sizeFrom, sizeName, type LengthUnit, type MarginText, type Paper } from "@/lib/pdf/page-shape-options";
import type { ResizeOptions } from "@/lib/pdf/resize";
import { USER_ERROR } from "@/lib/pdf/user-error";
import { runInWorker } from "@/lib/pdf/worker-client";
import { flowTool } from "@/tools/registry";
import { PickPagesFlow } from "@/components/page-select/PickPagesFlow";
import { resizeCopy as c } from "./copy";

const tool = flowTool("resize-pdf");

type Mode = "size" | "custom" | "margins";
type Remembered = { mode: Mode; paper: Paper; unit: LengthUnit; width: string; height: string } & MarginText;
const defaults: Remembered = { mode: "size", paper: "a4", unit: "mm", width: "210", height: "297", all: "10", top: "", right: "", bottom: "", left: "" };
const short = (v: unknown): v is string => typeof v === "string" && v.length <= 8;
const check = (s: Record<string, unknown>): Partial<Remembered> => ({
  ...(s.mode === "size" || s.mode === "custom" || s.mode === "margins" ? { mode: s.mode } : {}),
  ...(short(s.width) ? { width: s.width } : {}),
  ...(short(s.height) ? { height: s.height } : {}),
  ...(isPaper(s.paper) ? { paper: s.paper } : {}),
  ...(s.unit === "mm" || s.unit === "in" ? { unit: s.unit } : {}),
  ...(short(s.all) ? { all: s.all } : {}),
  ...Object.fromEntries(SIDES.filter((k) => short(s[k])).map((k) => [k, s[k]])),
});
const MODES: { value: Mode; label: string; shortLabel?: string }[] = [
  // The short name on phones and at 1024 to 1279, where the row also holds More options (Pages, spec U2).
  { value: "size", label: c.size, shortLabel: c.sizeShort },
  { value: "custom", label: c.custom },
  { value: "margins", label: c.margins },
];
const UNITS: { value: LengthUnit; label: string }[] = [
  { value: "mm", label: "mm" },
  { value: "in", label: "in" },
];
const PAPER_OPTIONS = (Object.keys(PAPERS) as Paper[]).map((value) => ({ value, label: PAPERS[value].label }));

/** What the engine gets, or null while the numbers as typed are not usable. */
function optionsFrom(o: Remembered): ResizeOptions | null {
  if (o.mode === "size") return { mode: "size", width: PAPERS[o.paper].width, height: PAPERS[o.paper].height };
  if (o.mode === "custom") {
    const size = sizeFrom(o.width, o.height, o.unit);
    return size && { mode: "size", ...size, exact: true };
  }
  const margins = marginsFrom(o, o.unit);
  return margins && { mode: "margins", margins };
}

/** Why the run must wait, in words. */
function needs(o: Remembered): string {
  if (o.mode === "custom") return c.needsSize(o.unit);
  return [o.all, ...SIDES.map((k) => o[k])].some((t) => t.trim().startsWith("-")) ? c.negative : c.needs;
}

/** The size a page will have, as the reader sees it, in points. */
function sizeAfter(page: { width: number; height: number }, options: ResizeOptions): { width: number; height: number } {
  if (options.mode === "margins") return { width: page.width + options.margins.left + options.margins.right, height: page.height + options.margins.top + options.margins.bottom };
  if (options.exact) return { width: options.width, height: options.height };
  const [long, short] = [Math.max(options.width, options.height), Math.min(options.width, options.height)];
  return page.width > page.height ? { width: long, height: short } : { width: short, height: long };
}

/**
 * Resize (spec F8 §2): put pages on another paper size (the content is scaled to fit), or add
 * margins around them. The shared pick-pages flow: click pages to change only those.
 */
export function ResizeTool() {
  const [opts, setOpts, optsLive] = useRemembered(tool.slug, defaults, check);
  const id = useId();
  const sidesSet = SIDES.filter((k) => opts[k].trim()).length;
  const options = optionsFrom(opts);
  return (
    <PickPagesFlow
      tool={tool}
      verb="resized"
      gridHint={c.gridHint}
      primaryLabel={c.primary}
      canRun={() => (options ? true : needs(opts))}
      decorate={(applies, { file, index }) => {
        // Each page says its size now and, when the run will change it, the size it gets.
        const page = file.pages?.[index];
        if (!page) return {};
        const now = sizeName(page.width, page.height, opts.unit);
        const next = applies && options ? sizeAfter(page, options) : page;
        const after = sizeName(next.width, next.height, opts.unit);
        return after === now ? { badge: now, label: c.tile(index + 1, file.pageCount, now) } : { badge: `${now} → ${after}`, label: c.tile(index + 1, file.pageCount, now, after) };
      }}
      run={async (sources, signal, onProgress) => {
        const options = optionsFrom(optsLive.current);
        if (!options) throw new Error(USER_ERROR + needs(optsLive.current));
        const out = await runInWorker(
          { kind: "resize", zipName: tool.flow.outputName?.(sources.map((s) => s.name)) ?? "", options, files: sources.map((s) => ({ name: s.name, source: s.source, password: s.password, pages: s.pages })) },
          { signal, onProgress },
        );
        return { name: out.name, type: out.type, blob: out.blob, size: out.blob.size, pageCount: out.pageCount, entries: out.entries, wasEncrypted: out.wasEncrypted, warnings: out.warnings };
      }}
      more={() =>
        opts.mode === "margins"
          ? {
              changed: sidesSet,
              reset: () => setOpts({ top: defaults.top, right: defaults.right, bottom: defaults.bottom, left: defaults.left }),
              content: {
                  extra: (
                    <fieldset className="flex flex-col gap-2.5">
                      <legend className="mb-2 text-sm font-semibold text-ink">{c.sides}</legend>
                      <div className="grid grid-cols-2 gap-2.5">
                        {SIDES.map((k) => (
                          <TextInput key={k} id={`${id}-${k}`} label={`${c.side[k]}, ${opts.unit}`} value={opts[k]} placeholder={c.same} maxLength={8} onChange={(v) => setOpts({ [k]: v })} />
                        ))}
                      </div>
                    </fieldset>
                  ),
              },
            }
          : null
      }
      renderOptions={() => (
        <div className="flex min-w-0 items-center gap-3 max-lg:flex-1 max-lg:flex-wrap max-lg:gap-2">
          {/* 1024 to 1439: the row also holds More options (Pages, spec U2), so the tabs sit closer and the typed sizes stay readable. */}
          <SegmentedControl look="tabs" label={c.mode} value={opts.mode} options={MODES} onChange={(mode) => setOpts({ mode })} className="shrink-0 lg:max-[1440px]:[&_.mp-tab]:px-3" />
          {/* One slot of one width for both modes: nothing beside it moves when the mode changes. */}
          {/* Typed sizes read whole ("210", "297.5"): tight side padding, centred, and more room from 1440. */}
          <div className="flex w-[288px] flex-none items-center gap-2 max-lg:w-full lg:max-[1440px]:w-[204px] lg:max-[1440px]:gap-1 [&_.mp-tab]:px-4 lg:max-[1440px]:[&_.mp-tab]:px-2 [&_input]:px-1.5 [&_input]:text-center lg:max-[1440px]:[&_input]:px-1">
            {opts.mode === "size" ? (
              <div className="min-w-0 flex-1">
                <Select id={`${id}-paper`} label={c.paper} hideLabel value={opts.paper} options={PAPER_OPTIONS} onChange={(paper) => setOpts({ paper: paper as Paper })} />
              </div>
            ) : opts.mode === "custom" ? (
              <>
                <TextInput id={`${id}-width`} label={`${c.width}, ${opts.unit}`} hideLabel value={opts.width} maxLength={8} inputMode="decimal" onChange={(width) => setOpts({ width })} className="min-w-0 flex-1" />
                <span aria-hidden="true" className="text-sm text-muted">
                  ×
                </span>
                <TextInput id={`${id}-height`} label={`${c.height}, ${opts.unit}`} hideLabel value={opts.height} maxLength={8} inputMode="decimal" onChange={(height) => setOpts({ height })} className="min-w-0 flex-1" />
                <SegmentedControl look="tabs" label={c.unit} value={opts.unit} options={UNITS} onChange={(unit) => setOpts({ unit })} className="shrink-0" />
              </>
            ) : (
              <>
                <TextInput id={`${id}-all`} label={`${c.margin}, ${opts.unit}`} hideLabel value={opts.all} maxLength={8} onChange={(all) => setOpts({ all })} className="min-w-0 flex-1" />
                <SegmentedControl look="tabs" label={c.unit} value={opts.unit} options={UNITS} onChange={(unit) => setOpts({ unit })} className="shrink-0" />
              </>
            )}
          </div>
        </div>
      )}
    />
  );
}
