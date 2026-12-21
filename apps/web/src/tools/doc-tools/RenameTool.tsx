"use client";
import { useEffect, useRef, useState } from "react";
import { useLiveState, useRemembered } from "@/components/page-select/hooks";
import { MoreOptions } from "@/components/page-select/MoreOptions";
import { ToolFlow } from "@/components/tool-flow/ToolFlow";
import type { FlowApi, ProcessFn, ReadyFile, ToolOutput } from "@/components/tool-flow/types";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { PlusIcon, TrashIcon } from "@/components/ui/icons";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { TextInput } from "@/components/ui/TextInput";
import type { Area } from "@/lib/pdf/area";
import { MAX_AREAS, RENAME_PATTERN, renameAll, textToken } from "@/lib/pdf/rename";
import type { TextPoint } from "@/lib/pdf/split-text";
import { flowTool } from "@/tools/registry";
import { renameCopy as c } from "./copy";
import "./doc-tools.css";

const tool = flowTool("rename-pdf");
const loadText = () => import("@/lib/pdf/split-text");
// The dialog and its drag box are loaded when first opened (they are no part of the first load).
const loadDialog = () => import("@/components/page-edit/AreaDialog");
type DialogModule = Awaited<ReturnType<typeof loadDialog>>;
type TextModule = Awaited<ReturnType<typeof loadText>>;

/** Where a title usually is: the top of the page, across most of its width, one line or two tall (a taller box caught the first body line too: key checks G-8). Each further area starts a little lower. */
const FIRST_AREA: Area = { x: 0.06, y: 0.04, w: 0.88, h: 0.09 };
const nextArea = (count: number): Area => ({ ...FIRST_AREA, y: Math.min(0.8, FIRST_AREA.y + count * 0.16) });
/** One text area: a box on one page (0-based) of every file. */
type Spot = { area: Area; page: number };
/** The pattern that uses every area in order: what the field holds until the person writes their own. */
const autoPattern = (count: number) => Array.from({ length: count }, (_, i) => textToken(i)).join(" ");
type Remembered = { pattern: string };
const defaults: Remembered = { pattern: RENAME_PATTERN };
const check = (s: Record<string, unknown>): Partial<Remembered> => (typeof s.pattern === "string" && s.pattern.length <= 200 ? { pattern: s.pattern } : {});

/**
 * The first file's text, page by page up to the last page an area is on: what the dialog and the
 * preview show. Read once, and again (after the page has settled, so stepping through pages reads
 * once) when an area moves to a later page. The other files are read by the run. A file that could
 * not be read is forgotten, so it is tried once more. Renders nothing.
 */
function ReadTexts({ files, need, asked, onFirst, onRead }: { files: ReadyFile[]; need: number; asked: Map<string, number>; onFirst: (first: ReadyFile | undefined) => void; onRead: (id: string, pages: TextPoint[][], tx: TextModule) => void }) {
  const report = useRef(onRead);
  report.current = onRead;
  const first = files[0];
  const tellFirst = useRef(onFirst);
  tellFirst.current = onFirst;
  useEffect(() => tellFirst.current(first), [first]);
  useEffect(() => {
    if (!first) return;
    const had = asked.get(first.id);
    if ((had ?? 0) >= Math.min(need, first.pageCount)) return;
    const timer = setTimeout(
      () => {
        asked.set(first.id, need);
        void loadText()
          .then(async (tx) => {
            const pages = await tx.readPagePoints(first.source, first.password, need);
            // No pages at all means the file could not be opened here, not that it has no text.
            if (pages.length) report.current(first.id, pages, tx);
            else asked.delete(first.id);
          })
          .catch(() => (had === undefined ? asked.delete(first.id) : asked.set(first.id, had)));
      },
      had === undefined ? 0 : 300,
    );
    return () => clearTimeout(timer);
  }, [first, need, asked]);
  return null;
}

/**
 * Rename by content (spec F10 §5): up to three boxes, each on a page of its own, mark the text; each
 * file is named after what its own pages have there. The files themselves are not changed.
 */
export function RenameTool() {
  const [opts, setOpts, optsLive] = useRemembered(tool.slug, defaults, check);
  const [spots, setSpots, spotsLive] = useLiveState<Spot[]>([]);
  const [active, setActive] = useState(0);
  const [points, setPoints, pointsLive] = useLiveState<Record<string, TextPoint[][]>>({});
  const [tx, setTx] = useState<TextModule | null>(null);
  const [first, setFirst] = useState<ReadyFile | undefined>();
  const [open, setOpen] = useState(false);
  const [areaDialog, setAreaDialog] = useState<DialogModule | null>(null);
  const apiRef = useRef<FlowApi | null>(null);
  const asked = useRef(new Map<string, number>()).current;
  const need = Math.max(1, ...spots.map((s) => s.page + 1));
  const at = Math.min(active, Math.max(0, spots.length - 1));
  const forget = () => {
    setSpots([]);
    setActive(0);
    setPoints({});
    asked.clear();
  };
  /** The pattern follows the number of areas while it is still the one made for them. */
  const follow = (from: number, to: number) => {
    const typed = optsLive.current.pattern.trim();
    if (!typed || typed === autoPattern(from)) setOpts({ pattern: autoPattern(to) });
  };

  const process: ProcessFn = async (files, signal, onProgress) => {
    const text = await loadText();
    const boxes = spotsLive.current.length ? spotsLive.current : [{ area: FIRST_AREA, page: 0 }];
    const last = Math.max(...boxes.map((b) => b.page + 1));
    const texts: string[][] = [];
    for (let i = 0; i < files.length; i++) {
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      const f = files[i];
      const had = pointsLive.current[f.id];
      const pages = had && had.length >= Math.min(last, f.pageCount) ? had : await text.readPagePoints(f.source, f.password, last).catch(() => []);
      texts.push(boxes.map((b) => (pages[b.page] ? text.textIn(pages[b.page], b.area) : "")));
      onProgress(((i + 1) / files.length) * 0.5);
    }
    const { names, kept } = renameAll(files.map((f, i) => ({ name: f.name, text: texts[i] })), optsLive.current.pattern);
    const warnings = kept.length ? [c.kept(kept.map((i) => files[i].name))] : undefined;
    if (files.length === 1) {
      const f = files[0];
      return { name: names[0], type: "application/pdf", blob: f.source, size: f.size, pageCount: f.pageCount, wasEncrypted: false, warnings } satisfies ToolOutput;
    }
    const { createZipWriter } = await import("@/lib/pdf/zip");
    const zip = createZipWriter();
    for (let i = 0; i < files.length; i++) {
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      zip.add(names[i], new Uint8Array(await files[i].source.arrayBuffer()));
      onProgress(0.5 + ((i + 1) / files.length) * 0.5);
    }
    const blob = zip.finish();
    return { name: tool.flow.outputName?.(files.map((f) => f.name)) ?? "", type: "application/zip", blob, size: blob.size, entries: names.map((name, i) => ({ name, pageCount: files[i].pageCount })), wasEncrypted: false, warnings };
  };

  /** What a spot catches in the first file: null while its page is still being read. */
  const firstPages = first ? points[first.id] : undefined;
  const caught = (s: Spot): string | null => {
    if (!first || !tx || !firstPages) return null;
    if (firstPages[s.page]) return tx.textIn(firstPages[s.page], s.area);
    return s.page >= first.pageCount ? "" : null;
  };
  const firstTexts = spots.map(caught);
  const firstName = first && spots.length && firstTexts.every((t) => t !== null) ? renameAll([{ name: first.name, text: firstTexts as string[] }], opts.pattern) : null;
  const choose = (where: string) => (
    <Button variant="line" data-testid={`rename-area-${where}`} onClick={() => { setSpots((all) => (all.length ? all : [{ area: FIRST_AREA, page: 0 }])); setOpen(true); if (!areaDialog) void loadDialog().then(setAreaDialog); }}>
      {spots.length ? c.change : c.choose}
    </Button>
  );
  const preview = (
    <p className="ip-doc-note ip-doc-line" aria-live="polite" data-testid="rename-preview">
      {!spots.length ? " " : !firstName ? c.reading : firstName.kept.length ? c.noText : (<>{c.becomes} <strong className="font-semibold text-ink-black">{firstName.names[0]}</strong></>)}
    </p>
  );
  const pattern = (where: string) => (
    <>
      <TextInput id={`rename-pattern-${where}`} label={c.pattern} hideLabel value={opts.pattern} placeholder={autoPattern(Math.max(1, spots.length))} maxLength={200} onChange={(v) => setOpts({ pattern: v })} />
      <p className="ip-doc-note">{spots.length > 1 ? c.patternHelpMany(spots.length) : c.patternHelp}</p>
    </>
  );
  const spot = spots[at];
  // The area in hand is in sight in the larger page view (key checks F10 G-14): a new box lower on the page is scrolled to.
  const activeY = spots[Math.min(active, spots.length - 1)]?.area.y;
  useEffect(() => {
    if (!open || activeY === undefined) return;
    const view = document.querySelector<HTMLElement>('dialog[open] [data-testid="page-view"]');
    if (view) view.scrollTop = Math.max(0, activeY * view.scrollHeight - 24);
    // Only when another area comes to hand: dragging the one in hand never moves the page under the pointer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, spots.length, open]);
  const addSpot = () => {
    follow(spots.length, spots.length + 1);
    setSpots((all) => [...all, { area: nextArea(all.length), page: all[at]?.page ?? 0 }]);
    setActive(spots.length);
  };

  return (
    <>
      <ToolFlow
        tool={tool}
        process={process}
        apiRef={apiRef}
        // Renaming reads the pages in the tab: nothing to fetch ahead.
        warm={() => {}}
        canRun={() => (spots.length ? true : c.needsArea)}
        onReset={() => {
          forget();
          setFirst(undefined);
          setOpen(false);
        }}
        renderMore={(ctx) => <MoreOptions changed={opts.pattern.trim() && opts.pattern.trim() !== autoPattern(Math.max(1, spots.length)) ? 1 : 0} disabled={ctx.disabled} onReset={() => setOpts({ pattern: autoPattern(Math.max(1, spots.length)) })} content={{ extra: <div className="flex flex-col gap-2">{pattern("more")}{preview}</div> }} />}
        renderOptions={(ctx) => (
          <div className="flex min-w-0 items-center gap-3 dock-bar:flex-1">
            <ReadTexts
              files={ctx.readyFiles}
              need={need}
              asked={asked}
              onFirst={(f) => {
                setFirst(f);
                // Every file taken away: the boxes were drawn for a file that is gone.
                if (!f) forget();
              }}
              onRead={(id, pages, mod) => {
                setTx(mod);
                // A shorter read that lands after a longer one never takes its place.
                setPoints((all) => ((all[id]?.length ?? 0) > pages.length ? all : { ...all, [id]: pages }));
              }}
            />
            <div className="ip-doc-two ip-doc-next min-w-0 dock-bar:flex-1">
              {choose("bar")}
              <p className="ip-doc-note" aria-hidden="true">{firstName && !firstName.kept.length ? firstName.names[0] : ""}</p>
            </div>
          </div>
        )}
      />
      {areaDialog && spot && (
        <areaDialog.AreaDialog
          open={open}
          onClose={() => setOpen(false)}
          file={first}
          api={apiRef.current}
          area={spot.area}
          // The box is on the page shown: stepping to another page takes the area there.
          onChange={(area, page) => setSpots((all) => all.map((s, i) => (i === at ? { area, page } : s)))}
          startAt={spot.page}
          onPage={(page) => setSpots((all) => (all[at] && all[at].page !== page ? all.map((s, i) => (i === at ? { ...s, page } : s)) : all))}
          large
          // Everything but the page: the header (four lines on a phone), the status line, the areas row and Done.
          reserve={{ whole: 360, large: 330 }}
          title={c.dialogTitle}
          help={c.dialogHelp}
          areaLabel={c.areaLabel}
          status={() => {
            const text = caught(spot);
            if (text === null) return c.reading;
            return text ? (<>{c.found} <strong className="font-semibold text-ink-black">{text}</strong></>) : c.nothing;
          }}
          controls={() => (
            // One line at every width (key checks F10 G-15): the word once, then a short tab for each area.
            <div className="flex min-h-11 w-full items-center gap-2" data-testid="rename-areas">
              {spots.length > 1 && (
                <>
                  <span className="text-[14px] font-semibold text-ink-black" aria-hidden="true">{c.area}</span>
                  <SegmentedControl look="tabs" label={c.areas} value={String(at)} options={spots.map((_, i) => ({ value: String(i), label: c.areaName(i + 1), node: <><span className="sr-only">{c.area} </span>{i + 1}</> }))} onChange={(v) => setActive(Number(v))} />
                </>
              )}
              {/* Delete sits by the tabs, never where Add was a moment ago: a second press there cannot take the new area away (G-15). */}
              {spots.length > 1 && (
                <IconButton
                  label={c.removeArea(at + 1)}
                  size="sm"
                  icon={<TrashIcon size={16} />}
                  tooltip={false}
                  data-testid="rename-area-remove"
                  onClick={() => {
                    follow(spots.length, spots.length - 1);
                    setSpots((all) => all.filter((_, i) => i !== at));
                    setActive(Math.max(0, at - 1));
                  }}
                />
              )}
              <span className="flex-1" />
              {/* With tabs in the row the button is its icon (a phone's row has no room for the words). */}
              {spots.length > 1 ? (
                <IconButton label={c.addArea} size="sm" tooltip={false} icon={<PlusIcon size={16} />} disabled={spots.length >= MAX_AREAS} data-testid="rename-area-add" onClick={addSpot} />
              ) : (
                <Button variant="plain" size="sm" iconStart={<PlusIcon size={16} />} data-testid="rename-area-add" onClick={addSpot}>
                  {c.addArea}
                </Button>
              )}
            </div>
          )}
        />
      )}
    </>
  );
}
