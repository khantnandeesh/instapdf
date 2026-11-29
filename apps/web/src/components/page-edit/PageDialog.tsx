"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FlowApi, LoadedFile } from "@/components/tool-flow/types";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { ChevronLeftIcon, ChevronRightIcon } from "../ui/icons";
import { IconButton } from "../ui/IconButton";
import { useMedia } from "../ui/useMedia";
import { PagePicture } from "./PagePicture";

/** The page is drawn once at this size (CSS px, longer side) and scaled by the layout; larger when it fills a wide dialog. */
const DRAW = 640;
const DRAW_LARGE = 1400;

export const pageDialogCopy = { prev: "Previous page", next: "Next page", done: "Done", zoomIn: "Larger page", zoomOut: "Whole page" };

export type PageDialogProps = {
  open: boolean;
  onClose: () => void;
  file: LoadedFile | undefined;
  api: FlowApi | null;
  title: string;
  help: string;
  /** The line under the page: what the setting does on the page shown. */
  status: (index: number) => ReactNode;
  /** An extra button beside Done. */
  action?: (index: number) => ReactNode;
  /** Show only the file's first pages (Rename reads the first page). */
  maxPages?: number;
  /** The page to show each time the dialog opens; without it the dialog stays where it was left. */
  startAt?: number;
  /** Told when the page on show changes (by the arrows or by `startAt`). */
  onPage?: (index: number) => void;
  /**
   * From 1024 px the page can fill a wide dialog and scroll inside it, so small text is readable
   * (key checks F10 G-4). `true` opens that way, `false` opens on the whole page; a button switches.
   * Left out: the whole page only. Below 1024 px the page is always whole (a finger on it draws, it cannot scroll).
   */
  large?: boolean;
};

/**
 * A dialog with one page of a file and something to set on it (an area to drag, an angle to turn).
 * `frame` wraps the page picture in the tool's own control; `controls` is a row under the status
 * line. The setting applies at once; the arrows step through the file's pages.
 */
export function PageDialog({
  open,
  onClose,
  file,
  api,
  title,
  help,
  status,
  action,
  maxPages = Infinity,
  startAt,
  onPage,
  large,
  frame,
  controls,
  reserve,
}: PageDialogProps & {
  frame: (page: ReactNode, index: number) => ReactNode;
  controls?: (index: number) => ReactNode;
  /** The height in px of everything in the dialog but the page, for a dialog with tall controls: on a short screen the page shrinks so the dialog still fits (never under 140 px; the dialog scrolls then). */
  reserve?: number | { whole: number; large: number };
}) {
  const [at, setAt] = useState(startAt ?? 0);
  const done = useRef<HTMLButtonElement>(null);
  const count = Math.min(file?.pageCount ?? 0, maxPages);
  const index = Math.min(at, Math.max(0, count - 1));
  const size = file?.pages?.[index] ?? { width: 1, height: 1.414 };
  const id = file?.id;
  const roomy = useMedia("(min-width: 1024px)");
  const [zoomed, setZoomed] = useState(large === true);
  const big = large !== undefined && roomy && zoomed;
  const told = useRef(onPage);
  told.current = onPage;
  useEffect(() => {
    if (open) told.current?.(index);
  }, [open, index]);

  useEffect(() => {
    if (open && startAt !== undefined) setAt(startAt);
  }, [open, startAt]);

  // As wide as the dialog allows, or as wide as about half the screen's height allows: the dialog always fits.
  const room = typeof reserve === "number" ? { whole: reserve, large: reserve } : reserve;
  const width = `min(100%, calc(${room ? `max(140px, min(52dvh, 100dvh - ${room.whole}px))` : "52dvh"} * ${size.width / size.height}))`;
  const picture = (
    <div className="max-w-full" style={{ width: big ? "100%" : width }} data-testid="page-frame">
      {frame(<PagePicture api={api} fileId={id} index={index} size={size} draw={big ? DRAW_LARGE : DRAW} show={open} />, index)}
    </div>
  );
  return (
    <Dialog
      open={open}
      wide={big}
      onClose={onClose}
      onCloseButton={onClose}
      title={title}
      description={help}
      initialFocusRef={done}
      footer={
        <>
          {action?.(index)}
          <Button ref={done} variant="primary" onClick={onClose}>
            {pageDialogCopy.done}
          </Button>
        </>
      }
    >
      <div className="flex flex-col items-center gap-3">
        {/* The width is the wrapper's, so the tool's frame is exactly as wide as the page picture: a box drawn in
            the frame is a box on the page (a narrower picture inside a wider frame read every box wrong; eval run 2).
            Large: the page fills the wide dialog and scrolls in its own view; the rest of the dialog stays put. */}
        {big ? (
          <div className="ip-scroll w-full overflow-y-auto overscroll-contain rounded-md" style={{ maxHeight: `max(200px, calc(100dvh - ${room?.large ?? 290}px))` }} data-ip-scroll="pages" data-testid="page-view">
            {picture}
          </div>
        ) : (
          picture
        )}
        <div className="flex w-full items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-sm text-ink" aria-live="polite" data-testid="area-text">
            {status(index)}
          </p>
          {large !== undefined && roomy && (
            <Button variant="plain" size="sm" className="shrink-0" aria-pressed={zoomed} onClick={() => setZoomed((z) => !z)} data-testid="page-zoom">
              {zoomed ? pageDialogCopy.zoomOut : pageDialogCopy.zoomIn}
            </Button>
          )}
          {count > 1 && (
            <div className="flex shrink-0 items-center gap-1">
              <IconButton label={pageDialogCopy.prev} size="sm" disabled={index === 0} onClick={() => setAt(index - 1)} icon={<ChevronLeftIcon size={16} />} />
              <span className="ip-area__count text-sm text-ink">
                {index + 1} / {count}
              </span>
              <IconButton label={pageDialogCopy.next} size="sm" disabled={index >= count - 1} onClick={() => setAt(index + 1)} icon={<ChevronRightIcon size={16} />} />
            </div>
          )}
        </div>
        {controls?.(index)}
      </div>
    </Dialog>
  );
}
