"use client";
import "@/components/ui/dialog.css";
import "./editor.css";
// The berry spinner's sizes and motion (Spinner, busy buttons): kept off the site-wide sheet, so the home page never loads it.
import "@/components/berry/berry-loader.css";
/**
 * Edit PDF (F16 E1): the route component. The landing is the shared F1 pieces only (title, drop
 * card, limits, privacy), so the route's first-load JS stays small (AC-86). The editor shell,
 * pdf.js and the engine are separate chunks, fetched on intent (pointer or focus on Choose PDF,
 * a drag, idle after load; the engine not on Data Saver or 2g) or on the pick itself. Picking a file
 * shows the editor's layout at once with placeholders (F25 §2, E1), never "Opening…" on the button.
 */
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { DropCard } from "@/components/tool-flow/DropCard";
import { EDITOR_MODES, EditorModeContext, type EditorMode } from "./context";
import { handOverAction, takeHandoff } from "@/lib/pdf/handoff";
import { ToolIntro } from "@/components/tool-flow/ToolIntro";
import { DropOverlay } from "@/components/tool-flow/DropOverlay";
import { FilePicker, type FilePickerHandle } from "@/components/tool-flow/FilePicker";
// The landing's errors are the shared floating notices, as on every tool page (bottom centre, with Dismiss).
import { NoticeStack } from "@/components/tool-flow/NoticeStack";
import { LimitsNote, PrivacyNote } from "@/components/tool-flow/notes";
import type { FlowNoticeInput } from "@/components/tool-flow/types";
import { copy } from "@/components/tool-flow/copy";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
// F23 cloud sources on the landing (E6): the same caret, menu and row as every tool (builds without them get a no-op module).
import { EditorCloudCaret, EditorCloudStatus, useEditorCloud } from "@/components/cloud/editor-cloud";
import { blankPdf, defaultPaper } from "@/lib/editor/blank";
import { earlyFetchAllowed } from "@/lib/editor/engine-load";
import { openPdf, prefetchPdfjs, type OpenedPdf } from "@/lib/pdf/pdfjs";
import { warmPdfjs } from "@/lib/pdf/pdfjs-warm";
// From icons-landing, not icons: the full set would join the first load (gen-editor-icons.mjs).
import { FilePlusBold, FileUpBold } from "./icons-landing";
import { prefetchEditorChunks } from "./idle-prefetch";
import { OpeningBody } from "./Opening";
import type { ShellProps } from "./EditorShell";
import { EDITOR_MAX_BYTES } from "@/lib/editor/limits";

// Only a locked PDF needs it: its own chunk, fetched after hydration, out of the first load.
const PasswordDialog = dynamic(() => import("@/components/tool-flow/PasswordDialog").then((m) => m.PasswordDialog), { ssr: false });

export const MAX_BYTES = EDITOR_MAX_BYTES;
const NONE: FlowNoticeInput[] = [];

type Opened = { name: string; bytes: Uint8Array; pdf: OpenedPdf; password?: string; key: number };

let shellModule: Promise<{ EditorShell: ComponentType<ShellProps> }> | null = null;
/** Fetches the editor chunk (the shell and its own imports). Safe to call often. */
export function prefetchShell() {
  shellModule ??= import("./EditorShell");
  shellModule.catch(() => (shellModule = null));
  prefetchPdfjs();
  return shellModule;
}

export function EditorTool({ mode = "edit" }: { mode?: EditorMode }) {
  const title = EDITOR_MODES[mode].title;
  const [opened, setOpened] = useState<Opened | null>(null);
  const [Shell, setShell] = useState<ComponentType<ShellProps> | null>(null);
  const [busy, setBusy] = useState(false);
  // The file being opened: the editor's layout shows at once with its name (F25 §8 "opening").
  const [pending, setPending] = useState<string | null>(null);
  // The file that was turned away, and why: one notice, the newest (a new pick replaces the last one's).
  const [notices, setNotices] = useState<FlowNoticeInput[]>([]);
  const router = useRouter();
  const [dragging, setDragging] = useState(false);
  const [locked, setLocked] = useState<{ name: string; bytes: Uint8Array; attempt: number; error?: string } | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const picker = useRef<FilePickerHandle>(null);
  // F23: ends the landing's cloud picks when a file comes from elsewhere (set below, with the cloud hub).
  const cancelCloud = useRef<(() => void) | undefined>(undefined);
  // A file is on its way in (set at once, before any state update lands): a cloud file arriving now is not opened over it.
  const opening = useRef(false);
  const open = !!(opened && Shell);

  // `mend`: the file would not open, so the notice offers the tool that may repair it, as the tool pages do.
  // Counts what the editor last heard about a file: an offer that arrives after a later file has opened or
  // been turned away finds its notice gone.
  const said = useRef(0);
  // The picker is away while the opening layout shows. After a file that would not open it takes focus
  // for the next try, in the render that brings it back (a frame's callback can come before that render).
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current || busy) return;
    if (open) refocus.current = false;
    else if (picker.current) {
      refocus.current = false;
      picker.current.focus();
    }
  });
  const say = useCallback(
    (text: string, mend?: File) => {
      const id = `e${++said.current}`;
      // The reason shows at once, whatever happens next.
      setNotices([{ id, tone: "danger", title: text }]);
      if (!mend) return;
      // The tool list is not in the landing's first load. The download card's lazy part already brings it
      // (its "keep going" chips), so the landing asks there and no page's chunks change. If that part
      // cannot be fetched, the notice stands without the offer.
      void import("./DownloadCard").then(
        (m) => {
          const repair = m.handoffTool("repair-pdf");
          if (repair) setNotices((prev) => prev.map((n) => (n.id === id ? { ...n, action: handOverAction(router, repair, [mend]) } : n)));
        },
        () => {},
      );
    },
    [router],
  );

  // Prefetch on idle after the landing has loaded (U-E13), at low priority and not with Data
  // Saver on or on 2g: the editor chunk and pdf.js with its workers first (the first page needs
  // them), then the engine (Edit text). With Data Saver they load on intent or on the pick.
  // Loaded, not evaluated (idle-prefetch.ts): evaluating the shell and pdf.js waits for intent or the pick.
  useEffect(() => {
    setHydrated(true);
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const go = () => {
      const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
      if (!earlyFetchAllowed(conn)) return;
      prefetchEditorChunks();
      void warmPdfjs("low").then(() => mode === "edit" && import("@/lib/editor/engine-client").then((m) => m.preloadEngine("low")));
    };
    const id = w.requestIdleCallback ? w.requestIdleCallback(go, { timeout: 4000 }) : window.setTimeout(go, 2500);
    return () => {
      if (!w.requestIdleCallback) clearTimeout(id);
    };
  }, [mode]);

  // `picked`: the file as it was picked, which a repair is handed as it is (no second copy of its bytes).
  // False when the file would not open.
  const finish = useCallback(async (name: string, bytes: Uint8Array, password?: string, picked?: File) => {
    const [mod, res] = await Promise.all([prefetchShell(), openPdf(bytes.slice(), password)]);
    if (!res.ok) {
      if (res.reason === "needPassword" || res.reason === "wrongPassword") {
        setLocked((l) => ({ name, bytes, attempt: (l?.attempt ?? 0) + (res.reason === "wrongPassword" ? 1 : 0), error: res.reason === "wrongPassword" ? copy.pwWrong : undefined }));
        return true;
      }
      say(copy.errorCorrupt(name), picked ?? new File([bytes as BlobPart], name, { type: "application/pdf" }));
      return false;
    }
    setLocked(null);
    setShell(() => mod.EditorShell);
    setOpened({ name, bytes, pdf: res.pdf, password, key: Date.now() });
    said.current++;
    setNotices([]);
    // A document is open: any cloud pick still in progress ends (its window closes).
    cancelCloud.current?.();
    return true;
  }, [say]);

  const openFile = useCallback(
    async (file: File, from: "local" | "cloud" = "local") => {
      if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return say(copy.errorType(file.name));
      if (file.size > MAX_BYTES) return say(copy.errorSize(file.name, 200));
      if (!file.size) return say(copy.errorCorrupt(file.name));
      // A local PDF that passed the checks wins over a cloud pick still in progress: that one ends now.
      // A wrong file (type, size) leaves the cloud pick alone.
      if (from === "local") cancelCloud.current?.();
      setBusy(true);
      setPending(file.name);
      opening.current = true;
      let ok = false;
      try {
        ok = await finish(file.name, new Uint8Array(await file.arrayBuffer()), undefined, file);
      } catch {
        say(copy.errorCorrupt(file.name), file);
      } finally {
        opening.current = false;
        setBusy(false);
        setPending(null);
      }
      if (!ok) refocus.current = true;
    },
    [finish, say],
  );

  // A file handed over from another tool's result, or from the other editor page's download card.
  useEffect(() => {
    const handed = takeHandoff(mode === "sign" ? "sign-pdf" : "edit-pdf");
    if (handed?.[0]) void openFile(handed[0]);
  }, [mode, openFile]);

  // A PDF picked from a cloud goes through the same open path as a local pick.
  // eslint-disable-next-line react-hooks/rules-of-hooks -- the flag is a build-time constant: the same call on every render
  const cloud = process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" ? useEditorCloud(
        (f) => void openFile(f, "cloud"),
        // Never over a file that is opening, a password being asked for, or an open document.
        () => !opening.current && !busy && !locked && !opened,
        () => picker.current?.element ?? null,
      ) : null;
  if (process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1") cancelCloud.current = cloud!.cancel;

  const openBlank = useCallback(async () => {
    cancelCloud.current?.();
    setBusy(true);
    setPending("blank.pdf");
    try {
      await finish("blank.pdf", blankPdf(defaultPaper(navigator.language)));
    } finally {
      setBusy(false);
      setPending(null);
    }
  }, [finish]);

  // Drop a PDF anywhere on the landing; paste a PDF (Ctrl/Cmd+V). The editor handles its own.
  useEffect(() => {
    if (open) return;
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
      void prefetchShell();
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const file = e.dataTransfer?.files[0];
      if (file) void openFile(file);
    };
    const paste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
      if (!file) return;
      e.preventDefault();
      void openFile(file);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
      window.removeEventListener("paste", paste);
    };
  }, [open, openFile]);

  const close = useCallback(() => {
    setOpened(null);
    requestAnimationFrame(() => picker.current?.focus());
  }, []);

  // One stack for the editor's own notices and the cloud's: two would sit on top of each other. Both show
  // over an open document too (another file that would not open, a cloud file that arrived too late).
  const cloudNotices = process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" ? cloud!.notices : NONE;
  // Over an open document the notice names the file and no more: its Repair PDF would leave the page
  // past the editor's "close without downloading?" question.
  const shown = [...cloudNotices, ...(open ? notices.map((n) => ({ ...n, action: undefined })) : notices)];
  const dismiss = (id: string) => {
    setNotices((prev) => prev.filter((n) => n.id !== id));
    if (process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1") cloud!.dismiss(id);
  };

  return (
    <EditorModeContext.Provider value={mode}>
    <div data-testid="editor" data-mode={mode} data-state={open ? "open" : busy ? "opening" : "empty"} data-hydrated={hydrated || undefined} data-notices="low">
      <DropOverlay active={dragging && !open} mode="add" />
      {(pending || locked) && !open ? (
        // Opening (F25 §8): the editor's layout with placeholders, from the frame the file is picked. A locked
        // file's password is asked for over it (eval G-5), and Skip goes back to the picker.
        // Busy only while it really opens: a password the dialog waits for is not "Opening…".
        <div className="ed-shell" data-testid="editor-opening" aria-busy={pending || busy ? true : undefined}>
          <div className="ed-opening">
            <header className="ed-top" role="group" aria-label="Document">
              <h1 className="ed-title">{title}</h1>
              <Badge tone="beta">Beta</Badge>
              <h2 className="ed-file truncate">{pending ?? locked?.name}</h2>
            </header>
            <OpeningBody busy={!!pending || busy} />
          </div>
        </div>
      ) : (
        !open && (
          <>
            <ToolIntro title={title} mark={<Badge tone="beta">Beta</Badge>} />
            <DropCard>
              <span onPointerEnter={() => void prefetchShell()} onFocus={() => void prefetchShell()} className={process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" ? "inline-flex max-sm:w-full" : "inline-flex"}>
                <FilePicker
                  ref={picker}
                  accept=".pdf,application/pdf"
                  multiple={false}
                  label={copy.pickerButton(false)}
                  disabled={busy}
                  icon={<FileUpBold size={24} />}
                  onFiles={(files) => void openFile(files[0])}
                  inputTestId="editor-input"
                  sources={process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" ? <EditorCloudCaret cloud={cloud!} /> : undefined}
                />
              </span>
              <p className="hidden text-sm text-muted [@media(pointer:fine)]:block">{copy.pickerHintOne}</p>
              {mode === "edit" && (
                <Button variant="plain" size="sm" iconStart={<FilePlusBold size={16} />} disabled={busy} onClick={() => void openBlank()} title="A blank A4 page (Letter in the US and Canada)">
                  Start with a blank page
                </Button>
              )}
              <LimitsNote text="One PDF, up to 200 MB" full="One PDF up to 200 MB. No page, save or hourly limits." />
              <PrivacyNote runtime="client" context="intro" />
            </DropCard>
          </>
        )
      )}
      {open && opened && Shell && <Shell key={opened.key} name={opened.name} bytes={opened.bytes} pdf={opened.pdf} password={opened.password} onClose={close} onOpenFile={(f) => void openFile(f)} onBlank={() => void openBlank()} />}
      {shown.length > 0 && <NoticeStack notices={shown} onDismiss={dismiss} />}
      {process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" && (
        // The cloud download's line has a reserved slot under the card (it never moves the page); no slot
        // while a document is open, so the page is exactly the screen tall (E1).
        <div className="relative">
          {!open && <div className="mt-2 min-h-6" />}
          <EditorCloudStatus cloud={cloud!} line={!open} />
        </div>
      )}
      <PasswordDialog
        open={!!locked}
        fileId={locked?.name ?? ""}
        fileName={locked?.name ?? ""}
        showApplyToAll={false}
        error={locked?.error}
        busy={busy}
        attempt={locked?.attempt ?? 0}
        onSubmit={(pw) => {
          if (!locked) return;
          setBusy(true);
          void finish(locked.name, locked.bytes, pw).finally(() => setBusy(false));
        }}
        onSkip={() => {
          setLocked(null);
          requestAnimationFrame(() => picker.current?.focus());
        }}
        fallbackFocus={() => picker.current?.element ?? null}
      />
    </div>
    </EditorModeContext.Provider>
  );
}
