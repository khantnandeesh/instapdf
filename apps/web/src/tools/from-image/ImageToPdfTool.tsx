"use client";
import { useEffect } from "react";
import { useRemembered } from "@/components/page-select/hooks";
import { MoreOptions } from "@/components/page-select/MoreOptions";
import { MmField, MmSlot } from "@/components/tool-flow/MmFields";
import { OptionFields, PageSetup } from "@/components/tool-flow/OptionFields";
import { lengthOf, typedLength } from "@/lib/units/length-text";
import { ToolFlow } from "@/components/tool-flow/ToolFlow";
import { ChevronDownIcon } from "@/components/ui/icons";
import type { MenuEntry } from "@/components/ui/Menu";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { sortPages, type SortKey } from "@/lib/page-list";
import type { ProcessFn } from "@/components/tool-flow/types";
import { CUSTOM_PAGE_MM, IMAGE_PAGE_SIZES, setImagePreviewLayout, type ImageLayout, type ImagePageSizeName } from "@/lib/pdf/images";
import { ORGANIZE_OPTIONS } from "@/lib/pdf/merge-options";
import { pdfOutputName, uniqueNames } from "@/lib/pdf/naming";
import { mergeCopy } from "@/tools/merge/copy";
import { AddMenus, EditorDialogs, EditWorkspace, usePrefetchEditing } from "@/tools/merge/editing";
import { fullHistory } from "@/tools/merge/full-history";
import { PlainMenuButton, SortGlyph, toolbarButton, usePageWorkspace } from "@/tools/merge/workspace";
import { flowTool } from "@/tools/registry";
import { fromImageCopy as c } from "./copy";

const tool = flowTool("jpg-to-pdf");

/** In the grid every image is its own page: the tile shows the whole image, whatever page size is chosen. */
const PREVIEW: ImageLayout = { size: "fit", orientation: "auto", margin: 0 };

type Remembered = { size: ImagePageSizeName; orientation: ImageLayout["orientation"]; margin: "0" | "36" | "72"; /** The maker's own page, in millimetres as typed. */ customW: string; customH: string; separate: boolean };
const defaults: Remembered = { size: "a4", orientation: "auto", margin: "0", customW: "210", customH: "297", separate: false };
const SIZES = (["fit", ...Object.keys(IMAGE_PAGE_SIZES), "custom"] as ImagePageSizeName[]).map((value) => ({ value, label: c.sizes[value] }));
/** A side in millimetres, with the one rule for typed lengths (lib/units/length-text.ts): "148.5" and "148,5" are the same side. */
const SIDE = { ...CUSTOM_PAGE_MM, decimals: 2 };
/** A typed side in millimetres, or null when it is not a size a page can have. */
const mm = (text: string) => lengthOf(text, SIDE);
/** A side as it was typed and kept: what the field itself takes. */
const SIDE_LENGTH = 7;
const typedSide = (v: unknown) => typeof v === "string" && typedLength(v, SIDE_LENGTH, SIDE.decimals) !== null;
const ORIENTATIONS = (["auto", "portrait", "landscape"] as const).map((value) => ({ value, label: c.orientations[value] }));
const MARGINS = (["0", "36", "72"] as const).map((value) => ({ value, label: c.margins[value] }));
const check = (s: Record<string, unknown>): Partial<Remembered> => ({
  ...(SIZES.some((o) => o.value === s.size) ? { size: s.size as ImagePageSizeName } : {}),
  ...(ORIENTATIONS.some((o) => o.value === s.orientation) ? { orientation: s.orientation as Remembered["orientation"] } : {}),
  ...(MARGINS.some((o) => o.value === s.margin) ? { margin: s.margin as Remembered["margin"] } : {}),
  ...(typedSide(s.customW) ? { customW: s.customW as string } : {}),
  ...(typedSide(s.customH) ? { customH: s.customH as string } : {}),
  ...(typeof s.separate === "boolean" ? { separate: s.separate } : {}),
});

const menuButton = `${toolbarButton} max-xl:size-11 max-xl:px-0`;

/**
 * Image to PDF (spec F12 §3): Organize's workspace for pictures. Each image (or TIFF frame) is one
 * page; drag to reorder, rotate, remove, then choose the page size, orientation and margin.
 */
export function ImageToPdfTool() {
  const ws = usePageWorkspace({ tool, history: fullHistory });
  usePrefetchEditing();
  const { pagesRef, sourcesRef } = ws;
  const [opts, setOpts, optsLive] = useRemembered("jpg-to-pdf", defaults, check);

  useEffect(() => {
    setImagePreviewLayout(PREVIEW);
    return () => setImagePreviewLayout(undefined);
  }, []);

  const sortBy = (key: SortKey) => ws.reorder(sortPages(pagesRef.current, sourcesRef.current, key), "sort", mergeCopy.sorted[key]);
  const sortItems = (): MenuEntry[] => {
    const enough = ws.readyPages.length >= 2;
    return (["name-asc", "name-desc", "date-asc", "date-desc"] as const).map((k) => ({ id: k, label: mergeCopy.sortItems[k], disabled: !enough, onSelect: () => sortBy(k) }));
  };

  const fixedShape = opts.size === "fit" || opts.size === "custom";
  const changed = (["size", "orientation", "margin", "separate"] as const).filter((k) => opts[k] !== defaults[k] && !(k === "orientation" && fixedShape)).length;
  const custom = opts.size === "custom";
  const customOk = !custom || (mm(opts.customW) !== null && mm(opts.customH) !== null);
  const side = (id: string, key: "customW" | "customH", compact: boolean, say: (words: string) => void) => (
    <MmField id={`${id}-${key}`} label={compact ? (key === "customW" ? c.customWidth : c.customHeight) : key === "customW" ? c.width : c.height} compact={compact} value={opts[key]} maxLength={SIDE_LENGTH} valid={mm(opts[key]) !== null} describedBy={`${id}-range`} onChange={(v) => setOpts({ [key]: v } as Partial<Remembered>)} onRefused={() => say(c.customRange)} className="flex-1" />
  );
  // The page's three fields twice, in the shared order (PageSetup): one compact row from 1280 px, labelled and stacked behind More options.
  const setup = (id: string, compact: boolean, say: (words: string) => void) => (
    <PageSetup
      row={compact}
      size={<Select id={`${id}-size`} label={c.size} hideLabel={compact} value={opts.size} options={SIZES} onChange={(size) => setOpts({ size })} />}
      // The second slot: the orientation, or the two sides of a page of the maker's own. A page that fits its
      // image takes the image's own way up: the choice reads Auto and is off, and the slot stays, so nothing shifts.
      // Behind More options a line under the slot says what a side may be (MmSlot).
      orientation={
        <MmSlot id={id} compact={compact} on={custom} valid={customOk} range={c.customRange} title={c.customUnitTitle} unit={compact && c.customUnit}>
          {custom ? (
            <>
              {side(id, "customW", compact, say)}
              <span className="pb-2.5 text-muted" aria-hidden="true">×</span>
              {side(id, "customH", compact, say)}
            </>
          ) : (
            <div className="min-w-0 flex-1">
              <Select id={`${id}-orientation`} label={c.orientation} hideLabel={compact} value={opts.size === "fit" ? "auto" : opts.orientation} options={ORIENTATIONS} disabled={opts.size === "fit"} onChange={(orientation) => setOpts({ orientation })} />
            </div>
          )}
        </MmSlot>
      }
      margin={<Select id={`${id}-margin`} label={c.margin} hideLabel={compact} value={opts.margin} options={MARGINS} onChange={(margin) => setOpts({ margin })} />}
    />
  );

  const layout = () => {
    const o = optsLive.current;
    return { ...ORGANIZE_OPTIONS, bookmarks: "remove" as const, imageLayout: { size: o.size, orientation: o.orientation, margin: Number(o.margin), custom: { width: mm(o.customW) ?? 210, height: mm(o.customH) ?? 297 } } };
  };
  const one = ws.runList(() => pagesRef.current, layout, (first) => pdfOutputName(first ?? "images.pdf"));
  /** One PDF, or one for each image in a ZIP (key checks F12 G-4). */
  const process: ProcessFn = async (ready, signal, onProgress, job) => {
    const pages = pagesRef.current;
    if (!optsLive.current.separate || pages.length < 2) return one(ready, signal, onProgress, job);
    const { createZipWriter } = await import("@/lib/pdf/zip");
    const made: { name: string; pageCount: number; bytes: Uint8Array }[] = [];
    const warnings: string[] = [];
    for (let i = 0; i < pages.length; i++) {
      const out = await ws.runList(() => [pages[i]], layout, (first) => pdfOutputName(first ?? "image.pdf"))(ready, signal, (f) => onProgress((i + f) / pages.length), job);
      made.push({ name: out.name, pageCount: out.pageCount ?? 1, bytes: new Uint8Array(await out.blob.arrayBuffer()) });
      for (const w of out.warnings ?? []) if (!warnings.includes(w)) warnings.push(w);
    }
    const names = uniqueNames(made.map((m) => m.name));
    const zip = createZipWriter();
    made.forEach((m, i) => zip.add(names[i], m.bytes));
    const blob = zip.finish();
    return { name: c.zipName, type: "application/zip", blob, size: blob.size, entries: made.map((m, i) => ({ name: names[i], pageCount: m.pageCount })), wasEncrypted: false, warnings: warnings.length ? warnings : undefined };
  };

  return (
    <>
      <ToolFlow
        tool={tool}
        {...ws.flowProps}
        process={process}
        canRun={() => (customOk ? true : c.customNeeds)}
        copyOverrides={{ pickerButton: c.pickerButton, pickerHint: c.pickerHint, limits: c.limits, limitsFull: c.limitsFull, statusEmpty: c.statusEmpty, errorType: c.errorType }}
        readyStatus={() => c.status(ws.readyPages.length)}
        renderWorkspace={(w) => <EditWorkspace ws={ws} w={w} labels={{ pages: { list: c.pagesLabel }, segments: { list: c.filesLabel } }} />}
        toolbarStart={(w) => (
          <PlainMenuButton label={c.sort} items={sortItems()} disabled={w.dimmed} className={menuButton} title={c.sort} data-testid="sort-menu">
            <SortGlyph />
            <span className="max-xl:sr-only">{c.sort}</span>
            <ChevronDownIcon size={16} className="max-xl:hidden" />
          </PlainMenuButton>
        )}
        toolbarEnd={(w) => <AddMenus ws={ws} w={w} loaded={[]} />}
        dockStart={ws.renderHistory}
        rowOptions={(ctx) => setup("i2p-row", true, ctx.announce)}
        renderOptions={() => null}
        renderMore={(ctx) => (
          <MoreOptions
            changed={changed}
            disabled={ctx.disabled}
            onReset={() => setOpts(defaults)}
            content={{
              extra: (
                <OptionFields>
                  {setup("i2p", false, ctx.announce)}
                  <Switch id="i2p-separate" label={c.separate} checked={opts.separate} onChange={(separate) => setOpts({ separate })} spread describedBy="i2p-separate-help" />
                  <p id="i2p-separate-help" className="-mt-2.5 text-[14px] text-muted">{c.separateHelp}</p>
                </OptionFields>
              ),
            }}
          />
        )}
      />
      <EditorDialogs ws={ws} />
    </>
  );
}
