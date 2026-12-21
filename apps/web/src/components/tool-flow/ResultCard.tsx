"use client";
import "./layout.css";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { swap } from "@/lib/motion/flow";
import { formatCount } from "@/lib/format-count";
import { formatBytes } from "@/lib/pdf/naming";
import { entryBlob, mimeOfName, storedZipEntries, type ZipEntrySlice } from "@/lib/pdf/zip-entries";
import type { FlowTool } from "@/tools/registry";
import { Button, buttonClasses } from "../ui/Button";
import { cx } from "../ui/cx";
import { IconButton } from "../ui/IconButton";
import { ArrowLeftIcon, CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, CloseIcon, DownloadIcon, DownloadSimpleIcon, EnlargeIcon, FileIcon, FilesIcon, ResetIcon, ShareIcon, ShieldIcon } from "../ui/icons";
import { Dialog } from "../ui/Dialog";
import { FileViewer, viewKind, type ViewFile } from "../result-viewer/FileViewer";
import { LinkButton } from "../ui/LinkButton";
import { MenuButton } from "../ui/Menu";
import { Notice } from "../ui/Notice";
import { RowButton } from "../ui/RowButton";
import { copy } from "./copy";
import { nextSteps } from "./next-steps";
import { slotCopy } from "./slot-copy";
import { PrivacyNote } from "./notes";
import type { ToolOutput } from "./types";
import { cloudUi, loadCloud } from "../cloud/tool-cloud";

/*
 * F23: every check is `process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1"` written out (a build-time constant),
 * shaped so that builds without cloud sources fold to main's exact code.
 */

/** F23: the cloud chunk for the result (Save to cloud and the origin privacy line). */
function useResultCloud() {
  const [ui, setUi] = useState(cloudUi);
  useEffect(() => {
    if (!ui) loadCloud().then(setUi, () => {});
  }, [ui]);
  return ui;
}

/**
 * The result's one Download (F25 §7, AC-646): in the action slot, in the primary's former box (the top
 * row from 1024px, the bottom dock below), with Save to Drive beside it when cloud sources are on. It
 * takes focus once it is a real link. The arrow turns into a tick for 2.4s on a click (motion.md T13).
 */
export function ResultDownload({
  output,
  tool,
  announce,
  onSaved,
  sizeAs,
}: {
  output: ToolOutput;
  tool: FlowTool;
  announce: (message: string) => void;
  /** The primary's label: Download is sized to fit it too, so it takes the primary's exact box (eval G-3). */
  sizeAs?: string;
  /** F23: a copy went to a cloud; the result's privacy line names it. */
  onSaved: (line: string) => void;
}) {
  // eslint-disable-next-line react-hooks/rules-of-hooks -- the flag is a build-time constant: the same call on every render
  const ui = process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" ? useResultCloud() : null;
  const SaveToCloud = process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" ? ui?.SaveToCloud : undefined;
  const download = useRef<HTMLAnchorElement>(null);
  // Created in an effect and revoked in its cleanup, so StrictMode's double mount never leaves the link
  // pointing at a revoked URL.
  const [url, setUrl] = useState<string | undefined>();
  useEffect(() => {
    const u = URL.createObjectURL(output.blob);
    setUrl(u);
    return () => {
      URL.revokeObjectURL(u);
      setUrl(undefined);
    };
  }, [output.blob]);
  const focused = useRef(false);
  useEffect(() => {
    if (url && !focused.current) {
      focused.current = true;
      // The flow parks focus on the tool's heading while the result arrives: from there, or from nowhere,
      // it goes to Download. Focus the visitor moved elsewhere meanwhile stays where they put it.
      const at = document.activeElement;
      if (!at || at === document.body || at.tagName === "H1") download.current?.focus({ preventScroll: true });
    }
  }, [url]);
  const [downloaded, setDownloaded] = useState(false);
  const arrow = useRef<HTMLSpanElement>(null);
  const tick = useRef<HTMLSpanElement>(null);
  const shownTick = useRef(false);
  // A layout effect: the crossfade starts from the commit that swaps the icons' CSS.
  useLayoutEffect(() => {
    if (downloaded === shownTick.current) return;
    shownTick.current = downloaded;
    if (downloaded) swap(arrow.current, tick.current, "tick");
    else swap(tick.current, arrow.current, "swap");
  }, [downloaded]);
  useEffect(() => {
    if (!downloaded) return;
    const t = setTimeout(() => setDownloaded(false), 2400);
    return () => clearTimeout(t);
  }, [downloaded]);
  const file = useMemo(() => (SaveToCloud ? new File([output.blob], output.name, { type: output.type }) : null), [SaveToCloud, output]);
  return (
    <>
      {/* F23: Save to Drive, a 48 px icon button before Download; from 1024 it sits in the status's place, and
          below 1024 in the dock row's room left of the slot (layout.css .ip-slot__drive). */}
      {process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" && SaveToCloud && file && (
        <span className="ip-slot__drive">
          <SaveToCloud file={file} toolName={tool.flow.title} server={tool.runtime === "server"} announce={announce} onSaved={onSaved} />
        </span>
      )}
      <a
        ref={download}
        href={url}
        download={output.name}
        aria-describedby="ip-result-summary"
        onClick={() => {
          setDownloaded(true);
          announce("Downloaded");
        }}
        className={buttonClasses("primary", "lg", "ip-slot__main ip-slot__download")}
        data-testid="save-main"
      >
        <span className="ip-slot__size" data-size={sizeAs}>
          <span className="inline-flex items-center gap-2">
            {/* Both icons share one cell; CSS shows one, lib/motion crossfades them. */}
            <span className="grid *:col-start-1 *:row-start-1">
              <span ref={arrow} className={downloaded ? "opacity-0" : undefined}>
                <DownloadIcon />
              </span>
              <span ref={tick} className={downloaded ? undefined : "opacity-0"}>
                <CheckIcon />
              </span>
            </span>
            {copy.download}
          </span>
        </span>
      </a>
    </>
  );
}

/** Next steps shown as chips, the popular ones; the rest are in the "More tools" menu beside them. */
const CONTINUE_SHOWN = 3;

/**
 * The result (F25 §7): the stage becomes it. From 1024px the output preview on the left (at least 85%
 * of the stage's height, at the page's aspect) and the info column on the right (max 420px, centred);
 * below, the preview fills the width up to 55dvh with the info under it. Download is not here: it is in
 * the action slot (`ResultDownload`).
 */
export function ResultCard({
  output,
  tool,
  continueTargets,
  onContinue,
  onStartOver,
  onBack,
  plain,
  announce,
  cloudLine,
  wide,
  ref,
}: {
  output: ToolOutput;
  /** From 1024 px the preview scrolls inside the stage; below, it shows the start and opens full screen. */
  wide?: boolean;
  tool: FlowTool;
  continueTargets: FlowTool[];
  onContinue: (target: FlowTool) => void;
  onStartOver: () => void;
  onBack: () => void;
  /** Set where the tool has nothing to choose before the run, to the number of files in it: the way back is to the files, not to editing. */
  plain?: number;
  announce: (message: string) => void;
  /** F23: the privacy line after a copy went to a cloud. */
  cloudLine?: string | null;
  /** The result's root (ToolFlow fades it out on Back to editing, T12). */
  ref?: Ref<HTMLElement>;
}) {
  // eslint-disable-next-line react-hooks/rules-of-hooks -- the flag is a build-time constant: the same call on every render
  const ui = process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" ? useResultCloud() : null;
  // eslint-disable-next-line react-hooks/rules-of-hooks -- as above
  const [originLine] = process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" ? useState(() => ui?.originPrivacyLine() ?? null) : [null];
  const line = process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" ? (cloudLine ?? originLine ?? ui?.originPrivacyLine() ?? null) : null;
  const isZip = output.type === "application/zip";
  const file = useMemo(() => new File([output.blob], output.name, { type: output.type }), [output]);
  const [canShare, setCanShare] = useState(false);
  // The first tools are chips; the rest are one menu, so the next step is a short row, not a wall of names.
  const targets = useMemo(() => nextSteps(continueTargets, tool.slug), [continueTargets, tool.slug]);
  const moreTargets = useMemo(() => targets.slice(CONTINUE_SHOWN).map((t) => ({ id: t.slug, label: t.name, onSelect: () => onContinue(t) })), [targets, onContinue]);
  useEffect(() => {
    try {
      setCanShare(typeof navigator.canShare === "function" && navigator.canShare({ files: [file] }));
    } catch {
      setCanShare(false);
    }
  }, [file]);
  // The file the preview shows: the result, or the entry of its ZIP picked in the list (stored entries: a slice, no copy).
  const [slices, setSlices] = useState<ZipEntrySlice[] | null>(null);
  const [pick, setPick] = useState(0);
  const entryCount = output.entries?.length ?? 0;
  useEffect(() => {
    let alive = true;
    setPick(0);
    setSlices(null);
    if (!isZip) return;
    storedZipEntries(output.blob).then(
      (s) => alive && setSlices(s && s.length === entryCount ? s : null),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [output.blob, isZip, entryCount]);
  const view = useMemo<ViewFile | null>(() => {
    if (!isZip) return { blob: output.blob, name: output.name, type: output.type };
    const e = slices?.[pick];
    return e ? { blob: entryBlob(output.blob, e, mimeOfName(e.name)), name: e.name, type: mimeOfName(e.name) } : null;
  }, [output, isZip, slices, pick]);
  const pageCount = output.pageCount ?? output.entries?.reduce((s, e) => s + e.pageCount, 0) ?? 0;
  // "5 pages, 21 KB." A ZIP says how many files it holds (spec F4/F5 UI P-3 "Result").
  // An output that is not PDF pages names its own unit ("3 images", "1,204 words").
  const lead = output.lead ?? (isZip && output.entries ? copy.files(output.entries.length) : copy.pages(pageCount));
  const base = `${lead}, ${formatBytes(output.size)}.`;
  const summary = output.note ? `${base} ${output.note}` : base;
  const titleId = "ip-result-title";

  return (
    <section ref={ref} aria-labelledby={titleId} className="ip-result" data-testid="result">
      <ResultPreview output={output} view={view} wide={!!wide} pick={pick} count={isZip ? entryCount : 0} onPick={slices ? setPick : undefined} />
      <div className="ip-result__info">
        <h2 id={titleId} className="flex items-center gap-3 font-display text-[22px] leading-[1.2] font-semibold text-ink-black">
          <span className="mp-tick-in grid size-10 shrink-0 place-items-center rounded-full bg-[var(--mp-alert-ok-bg)] text-leaf">
            <CheckIcon size={24} />
          </span>
          {slotCopy.resultTitle(output.type)}
        </h2>
        {/* The file: what it is called and what is in it, with the privacy line as the card's foot. On phones
            the card is two hairlines with no sides, and no icon: the name and its summary keep the column's
            whole width, so each stays on one line above the Download dock (tool-layout "result fit"). */}
        <div className="ip-filecard max-sm:rounded-none max-sm:border-x-0 max-sm:bg-transparent">
          <div className="flex items-center gap-3 p-3 max-sm:px-0">
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-milk text-brand-strong max-sm:hidden">{isZip ? <FilesIcon size={22} /> : <FileIcon size={22} />}</span>
            <div className="min-w-0">
              {/* A file's name is a value, not a heading over the line below it: not a paragraph, so no reader takes it for one. */}
              <div className="font-display text-[17px] leading-[1.3] font-semibold break-all text-ink-black" data-testid="result-name">
                {output.name}
              </div>
              <p id="ip-result-summary" className="text-sm text-muted tabular-nums">
                {summary}
              </p>
            </div>
          </div>
          <div className="ip-filecard__foot px-3 py-2 max-sm:px-0">
            {process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" && tool.runtime === "client" && line ? (
              // F23: the privacy line names the cloud the files came from or went to (PrivacyNote's look).
              <p className="flex items-center gap-2 text-sm text-ink" data-testid="privacy-result">
                <ShieldIcon size={18} className="shrink-0 text-brand-strong" />
                {line}
              </p>
            ) : (
              <PrivacyNote runtime={tool.runtime} context="result" />
            )}
          </div>
        </div>
        {isZip && output.entries && <EntryList output={output} entries={output.entries} slices={slices} pick={pick} onPick={setPick} announce={announce} />}
        {(output.notes?.length || output.warnings?.length || output.wasEncrypted) && (
          <div className="flex flex-col gap-2">
            {output.notes?.map((t) => (
              <Notice key={t} tone="success">
                {t}
              </Notice>
            ))}
            {output.warnings?.map((t) => (
              <Notice key={t} tone="warning">
                {t}
              </Notice>
            ))}
            {output.wasEncrypted && <Notice tone="warning">{resultCopy.unencrypted}</Notice>}
          </div>
        )}
        {(canShare || output.copyText !== undefined) && (
          // What else to do with the file, as one row of equal buttons (Download is in the action slot).
          <div className="flex flex-wrap gap-2">
            {output.copyText !== undefined && <CopyText text={output.copyText} announce={announce} />}
            {canShare && (
              <Button
                variant="line"
                className="max-sm:flex-1"
                iconStart={<ShareIcon size={16} />}
                onClick={() => {
                  navigator.share({ files: [file] }).catch(() => {});
                }}
              >
                {resultCopy.share}
              </Button>
            )}
          </div>
        )}
        {!isZip && targets.length > 0 && (
          <div>
            <h3 className="font-display text-eyebrow text-ink">{resultCopy.keepGoing}</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {targets.slice(0, CONTINUE_SHOWN).map((t) => (
                <Button key={t.slug} variant="soft" onClick={() => onContinue(t)}>
                  {t.name}
                </Button>
              ))}
              {moreTargets.length > 0 && (
                <MenuButton label={resultCopy.moreTools} items={moreTargets} sheet className={buttonClasses("soft")} data-testid="continue-more">
                  {resultCopy.moreTools}
                  <ChevronDownIcon size={14} />
                </MenuButton>
              )}
            </div>
          </div>
        )}
        {/* The ways out, a quiet pair of the same kind under a hairline. */}
        <div className="flex flex-wrap items-center gap-x-5 border-t border-sand pt-1">
          <LinkButton onClick={onBack} className="inline-flex items-center gap-2">
            <ArrowLeftIcon size={16} />
            {plain ? slotCopy.backToFiles(plain > 1) : slotCopy.backToEditing}
          </LinkButton>
          <LinkButton onClick={onStartOver} className="inline-flex items-center gap-2">
            <ResetIcon size={16} />
            {slotCopy.startOver}
          </LinkButton>
        </div>
      </div>
    </section>
  );
}

const ROWS = 4;
const ROWS_PHONE = 3;

/**
 * The ZIP's entries (spec F4/F5 UI P-13, decision 7): up to 4 rows (3 on phones), then "Show all {n}",
 * which grows the list in place. Each row downloads its own file, sliced from the ZIP (stored entries,
 * nothing is copied), so a phone gets one part in one tap without unzipping.
 */
function EntryList({ output, entries, slices, pick, onPick, announce }: { output: ToolOutput; entries: { name: string; pageCount: number; detail?: string }[]; slices: ZipEntrySlice[] | null; pick: number; onPick: (index: number) => void; announce: (message: string) => void }) {
  const [more, setMore] = useState(false);
  // The file on show is always in the list: stepping past the first rows opens the rest.
  const all = more || pick >= ROWS_PHONE;
  const setAll = setMore;
  const list = useRef<HTMLUListElement>(null);
  // "Show all" removes itself: focus goes to the first row it revealed, not to body.
  const revealAt = useRef(-1);
  useEffect(() => {
    const at = revealAt.current;
    if (!more || at < 0) return;
    revealAt.current = -1;
    const row = list.current?.children[at] as HTMLElement | undefined;
    const target = row?.querySelector<HTMLElement>("button") ?? row;
    if (target === row) row?.setAttribute("tabindex", "-1");
    target?.focus();
  }, [more]);
  const shown = all ? entries : entries.slice(0, ROWS);
  const rest = all ? 0 : entries.length - ROWS;
  return (
    <div className="ip-filecard p-1" data-testid="result-well">
      <ul ref={list} className="flex flex-col" data-testid="result-entries">
        {shown.map((e, i) => (
          <li key={i} className={cx("ip-entry", !all && i >= ROWS_PHONE && "max-sm:hidden")} data-current={slices && i === pick ? "" : undefined}>
            {/* The row shows its file in the preview; the arrow beside it downloads that one file. */}
            <RowButton className="ip-entry__pick" current={!!slices && i === pick} disabled={!slices} onClick={() => onPick(i)} data-testid="entry-pick">
              <span className="block truncate text-ink" title={e.name}>
                {e.name}
              </span>
              <span className="block text-help text-muted tabular-nums">{e.detail ?? copy.pages(e.pageCount)}</span>
            </RowButton>
            {slices && <EntryDownload name={e.name} blob={() => entryBlob(output.blob, slices[i], mimeOfName(e.name))} announce={announce} />}
          </li>
        ))}
      </ul>
      {(rest > 0 || (!all && entries.length > ROWS_PHONE)) && (
        <LinkButton
          onClick={() => {
            // The first row not shown yet: the 4th row on phones (it is rendered but hidden), else the 5th.
            const rows = [...(list.current?.children ?? [])] as HTMLElement[];
            const hidden = rows.findIndex((r) => r.offsetParent === null);
            revealAt.current = hidden >= 0 ? hidden : rows.length;
            setAll(true);
          }}
          className={cx("text-[15px]", rest <= 0 && "sm:hidden")}
        >
          {resultCopy.showAll(entries.length)}
        </LinkButton>
      )}
    </div>
  );
}

/** One entry's 36px download button; the arrow turns into a tick for a moment (motion.md T13). */
function EntryDownload({ name, blob, announce }: { name: string; blob: () => Blob; announce: (message: string) => void }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 2400);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <IconButton
      label={resultCopy.downloadEntry(name)}
      variant="raised"
      className="size-9 shrink-0"
      data-testid="entry-download"
      icon={done ? <CheckIcon size={18} className="mp-tick-in" /> : <DownloadSimpleIcon size={18} />}
      onClick={() => {
        const url = URL.createObjectURL(blob());
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        setDone(true);
        announce(resultCopy.downloadedEntry(name));
      }}
    />
  );
}

/** Result-only wording (kept out of the flow's first-load copy, `copy.ts`). */
const resultCopy = {
  unencrypted: "This copy has no password. Anyone who has the file can open it.",
  keepGoing: "Keep going with this file",
  moreTools: "More tools",
  share: "Share",
  copyText: "Copy text",
  copied: "Copied",
  copyFailed: "The text could not be copied. Download the file instead.",
  /** ZIP result (spec F4/F5 UI P-13). */
  showAll: (n: number) => `Show all ${formatCount(n)}`,
  downloadEntry: (name: string) => `Download ${name}`,
  downloadedEntry: (name: string) => `Downloaded ${name}`,
};

/** "Copy text" on a text result: the label confirms for a moment, and the live region says it. */
function CopyText({ text, announce }: { text: string; announce: (message: string) => void }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 2400);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <Button
      variant="line"
      className="max-sm:flex-1"
      iconStart={done ? <CheckIcon size={16} className="mp-tick-in" /> : <FilesIcon size={16} />}
      data-testid="copy-text"
      onClick={() => {
        // No clipboard in an insecure context or some in-app browsers: say so instead of throwing.
        (navigator.clipboard?.writeText(text) ?? Promise.reject(new Error("no clipboard"))).then(
          () => {
            setDone(true);
            announce(resultCopy.copied);
          },
          () => announce(resultCopy.copyFailed),
        );
      }}
    >
      {/* Both labels share one grid cell, so the button keeps its width when the label changes. */}
      <span className="grid text-center *:[grid-area:1/1]">
        <span className={cx(done && "invisible")}>{resultCopy.copyText}</span>
        <span className={cx(!done && "invisible")} aria-hidden={!done}>
          {resultCopy.copied}
        </span>
      </span>
    </Button>
  );
}

/**
 * The preview (F25 §7, owner 28 Nov 2026): the shared viewer on the file picked in the list. From 1024 px
 * it scrolls through the file inside the stage; below, it shows the start, and a tap opens it full screen.
 * A ZIP steps through its files here too ("1 / 3 files").
 */
function ResultPreview({ output, view, wide, pick, count, onPick }: { output: ToolOutput; view: ViewFile | null; wide: boolean; pick: number; count: number; onPick?: (index: number) => void }) {
  const [full, setFull] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const files =
    count > 1 ? (
      <span className="ip-viewer__group">
        {onPick && <IconButton size="sm" label={previewCopy.previous} icon={<ChevronLeftIcon size={16} />} disabled={pick <= 0} onClick={() => onPick(pick - 1)} />}
        <span className="ip-viewer__num" data-testid="result-counter">
          {slotCopy.partsCounter(count, pick + 1)}
        </span>
        {onPick && <IconButton size="sm" label={previewCopy.next} icon={<ChevronRightIcon size={16} />} disabled={pick >= count - 1} onClick={() => onPick(pick + 1)} />}
      </span>
    ) : undefined;
  // The tool's own picture or text of its first file stands in where the file cannot be drawn (a TIFF).
  const viewer = (mode: "scroll" | "fit", controls?: ReactNode) =>
    view ? <FileViewer key={pick} file={view} mode={mode} poster={pick === 0 ? output.preview : undefined} fallbackText={pick === 0 ? output.previewText : undefined} controls={controls} /> : <FileViewer file={{ blob: output.blob, name: output.name, type: "" }} mode="fit" poster={output.preview} fallbackText={output.previewText} controls={controls} />;
  const canOpen = !!view && viewKind(view.type) !== "other";
  return (
    <div
      className="ip-result__preview"
      data-testid="result-preview-box"
      // Below 1024 px a tap on the page opens it full screen (the corner button does the same for keys).
      onClick={(e) => !wide && canOpen && (e.target as HTMLElement).closest("[data-testid=result-preview]") && setFull(true)}
    >
      {/* Full screen sits in the viewer's own bar, with the zoom and the page count: the bar is centred on the
          preview, so the control is never adrift in the stage beside a narrow page (visual gate, 29 Nov). */}
      {viewer(
        wide ? "scroll" : "fit",
        canOpen ? (
          <>
            {files}
            <IconButton ref={opener} size="sm" label={previewCopy.open} icon={<EnlargeIcon size={16} />} onClick={() => setFull(true)} data-testid="preview-open" />
          </>
        ) : (
          files
        ),
      )}
      {canOpen && (
        <Dialog open={full} variant="fullscreen" className="ip-result__full" title={previewCopy.title(view.name)} onClose={() => setFull(false)} returnFocusRef={opener}>
          <div className="ip-result__fullbody" data-testid="preview-full">
            <div className="ip-result__fullbar">
              <span className="min-w-0 flex-1 truncate font-display text-[17px] font-semibold text-ink-black">{view.name}</span>
              <IconButton variant="raised" label={previewCopy.close} icon={<CloseIcon size={18} />} onClick={() => setFull(false)} />
            </div>
            <div className="min-h-0 flex-1">{full && viewer("scroll", files)}</div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

const previewCopy = {
  open: "Open the preview full screen",
  close: "Close the preview",
  previous: "Previous file",
  next: "Next file",
  title: (name: string) => `Preview of ${name}`,
};
