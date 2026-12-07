"use client";
import dynamic from "next/dynamic";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode, type RefObject } from "react";
import { Button } from "../ui/Button";
import { TextArea } from "../ui/TextArea";
import { TextInput } from "../ui/TextInput";
import { cx } from "../ui/cx";
import { PlusIcon } from "../ui/icons";
import { sourceFiles, type SourceTile } from "./source-file";
import type { FlowApi, FlowContext, ReadyFile } from "./types";

// The shared lazy chunk the flow's other dialogs use.
const Dialog = dynamic(() => import("../ui/Dialog").then((m) => m.Dialog), { ssr: false });

/** What a tool says in one source's dialog, and how the text there becomes a file. The button's own words are PasteSource's. */
export type PasteWords = {
  title: string;
  /** The field's name. */
  label: string;
  placeholder: string;
  /** Under the field: what happens to the text. */
  hint: string;
  /** Under the hint, when the source sends something other than a file the visitor chose: where it goes and how long it is kept. */
  privacy?: string;
  /** The quiet button: the text becomes a file in the flow and nothing starts ("Add address"), for whoever wants the options first. */
  confirm: string;
  /** The filled button, and Enter: the same, and the tool's run starts with the remembered options ("Convert to PDF"). */
  convert: string;
  /** One line (a web address) in place of the text box. Enter converts. */
  line?: boolean;
  /** How the file made here is shown and treated in the flow where that is not as a picked file (source-file.ts): a web address. */
  tile?: Omit<SourceTile, "title" | "change">;
  /** Text pasted on the page, outside any field, is this source's: the dialog opens with it in (`PasteSources`). */
  takes?: (text: string) => boolean;
  /** The text as the file to hand to the flow, or the words to show in the hint's place (an empty field, text that is not what the source takes). */
  make: (text: string) => File | string;
  /** Each time the dialog opens: what this source's job needs started ahead of it (the service that loads a web page). Nothing of the visitor's goes with it. */
  opened?: () => void;
  /**
   * A source whose file is replaced through its own dialog and never through the file chooser
   * (`changeFor`): the button's words, in the toolbar and after a failed run that only other text can
   * mend, and the text of a file this source made (`undefined` for any other file), so the dialog opens
   * on it again. That text is the tile's tooltip and accessible name too.
   */
  change?: string;
  textOf?: (file: { source: Blob }) => string | undefined;
};

export type PasteDialogProps = {
  words: PasteWords;
  open: boolean;
  onClose: () => void;
  /** `run`: the filled button or Enter made it, so the tool's run starts as soon as the file is in. */
  onFile: (file: File, run?: boolean) => void;
  /** The text the field starts with. */
  initial?: string;
  /** `initial` was pasted on the page: the cursor is at its end. Any other kept text is selected at each opening. */
  pasted?: boolean;
  returnFocusRef?: RefObject<HTMLElement | null>;
  /** Where focus goes at closing when what opened the dialog is gone (the failure's button, once the file made here has replaced the failed one). */
  fallbackFocus?: () => HTMLElement | null;
};

/** What `PasteSource` loads at the first press: this dialog and each of the tool's sources by name. */
export type PasteParts<K extends string = string> = { PasteDialog: ComponentType<PasteDialogProps>; sources: Record<K, PasteWords> };

/** Long enough that no address or line is cut short without a word: what is too long is `make`'s to refuse. */
const LINE_MAX = 8192;

/**
 * The dialog behind `PasteSource`: one field (a text box, or one line), the source's hint, and two ways
 * on that both ask the source for the file (`PasteWords.make`): the quiet button adds it, and the filled
 * one, last in the footer, adds it and starts the tool's run (docs/specs/f14-html-to-pdf.md §4.3). Text
 * that makes no file adds nothing and says why in the hint's place. Enter in the one line, and Ctrl or
 * Cmd with Enter in the text box, are the filled button. There is no Cancel: the close button and Escape
 * close it and keep the text for the next opening, and so does a file the flow turns away (pasted code
 * over the tool's size limit is still in the box to cut down). The text is never cleared here: a file
 * the flow takes ends the empty state, and the source's button goes with it.
 */
export function PasteDialog({ words, open, onClose, onFile, initial = "", pasted, returnFocusRef, fallbackFocus }: PasteDialogProps) {
  const [text, setText] = useState(initial);
  const [problem, setProblem] = useState("");
  // Each opening starts with the hint: what was wrong last time is not said again before a new try.
  const [was, setWas] = useState(open);
  if (was !== open) {
    setWas(open);
    if (open) setProblem("");
  }
  const { opened } = words;
  useEffect(() => {
    if (open) opened?.();
  }, [open, opened]);
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  // At each opening kept text is selected, so typing replaces it; text pasted on the page has the cursor
  // at its end, once. Set before the dialog moves focus in (a frame later), which leaves a selection as
  // it finds it. The field may be the last opening's: the dialog keeps its body while it fades out.
  const atEnd = useRef(pasted);
  useLayoutEffect(() => {
    const el = field.current;
    if (!open || !el) return;
    if (atEnd.current) el.setSelectionRange(el.value.length, el.value.length);
    else el.select();
    atEnd.current = false;
  }, [open]);
  const id = useId();
  const confirm = (run?: boolean) => {
    const made = words.make(text);
    if (typeof made === "string") {
      setProblem(made);
      return void field.current?.focus();
    }
    if (words.tile) sourceFiles.set(made, { ...words.tile, change: words.change, title: words.textOf?.({ source: made }) });
    onClose();
    onFile(made, run);
  };
  const convert = () => confirm(true);
  const shared = {
    id: `${id}-text`,
    label: words.label,
    hideLabel: true,
    placeholder: words.placeholder,
    value: text,
    invalid: !!problem,
    // What is wrong takes the hint's place; where the text goes (a web address) is always read with the field.
    describedBy: `${id}-${problem ? "problem" : "hint"}${words.privacy ? ` ${id}-privacy` : ""}`,
    onChange: (next: string) => {
      setText(next);
      setProblem("");
    },
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      onCloseButton={onClose}
      title={words.title}
      wide={!words.line}
      initialFocusRef={field}
      returnFocusRef={returnFocusRef}
      fallbackFocus={fallbackFocus}
      footer={
        <>
          <Button variant="ghost" onClick={() => confirm()} data-testid="paste-confirm">
            {words.confirm}
          </Button>
          <Button variant="primary" onClick={convert} data-testid="paste-convert">
            {words.convert}
          </Button>
        </>
      }
    >
      {words.line ? <TextInput ref={field} type="url" inputMode="url" maxLength={LINE_MAX} onEnter={convert} {...shared} /> : <TextArea ref={field} code onSubmit={convert} className="h-[min(46dvh,320px)]" {...shared} />}
      {/* The hint and what is wrong share one cell, so the taller of the two is always held and the dialog keeps its height. */}
      <div className="grid text-sm">
        <p id={`${id}-hint`} className={cx("col-start-1 row-start-1 text-muted", problem && "invisible")}>
          {words.hint}
        </p>
        {problem && (
          <p id={`${id}-problem`} role="alert" className="col-start-1 row-start-1 font-semibold text-danger">
            {problem}
          </p>
        )}
      </div>
      {words.privacy && (
        <p id={`${id}-privacy`} className="text-sm text-muted">
          {words.privacy}
        </p>
      )}
    </Dialog>
  );
}

/** The dialog opened again from a failed run, on the text that failed. `tick` changes at each press of the button. */
function PasteAgain({ tick, ...dialog }: Omit<PasteDialogProps, "open" | "onClose"> & { tick: number }) {
  const [open, setOpen] = useState(true);
  const [seen, setSeen] = useState(tick);
  if (seen !== tick) {
    setSeen(tick);
    setOpen(true);
  }
  return <PasteDialog {...dialog} open={open} onClose={() => setOpen(false)} />;
}

/** One per dialog asked for, as its `key`: each is mounted anew, on the text of the file it changes. */
let asked = 0;

/** A file in the flow that one of a tool's sources made, and the way to another one in its place. */
export type SourceChanger = { label: string; open: () => void };

/**
 * For a file one of these sources made, where the source names its own way to another (`change`): the
 * button's words and what it opens, the source's dialog on the file's text, in place of "Replace file"
 * and the file chooser. The toolbar's replace button uses it, and so does a failed run that only other
 * text can mend (`ProcessError.otherFile`). `show` puts the dialog on the page (the tool keeps the last
 * one mounted); the file made there takes the old one's place in `flow`, and the filled button there
 * starts the run as it does in the card's dialog. `undefined` for any other file.
 */
export const changeFor =
  (sources: Record<string, PasteWords>) =>
  (files: readonly Pick<ReadyFile, "id" | "source">[], flow: FlowApi | null, show: (dialog: ReactNode) => void): SourceChanger | undefined => {
    const [file] = files;
    if (!file || !flow) return;
    for (const words of Object.values(sources)) {
      const text = words.change ? words.textOf?.(file) : undefined;
      if (text === undefined) continue;
      const onFile = (next: File, run?: boolean) => {
        flow.removeFiles(files.map((f) => f.id));
        // The button that opened the dialog is the trigger (the flow's own fallback where it is gone), so focus goes on to the main button once the file is in.
        void flow.intake([next], from?.isConnected ? from : flow.fallbackFocus(), run);
      };
      // The tool keeps the dialog asked for before this one mounted, closed, on its own text: a new key puts
      // this one in its place, so the first press opens it and the field holds this file's text.
      const key = ++asked;
      let tick = 0;
      let from: HTMLElement | null = null;
      return {
        label: words.change!,
        open: () => {
          from = document.activeElement as HTMLElement | null;
          show(<PasteAgain key={key} tick={++tick} words={words} initial={text} onFile={onFile} fallbackFocus={flow.fallbackFocus} />);
        },
      };
    }
  };

/**
 * The toolbar's replace button for a file one of these sources made (ToolFlow `replaceButton`): the
 * source's words, and its dialog on the file's text. Nothing for any other file, which keeps the file
 * picker. Below 1024 px it is the dock's icon button, as the picker is there, its name kept for
 * assistive tech. `hidden`: the error's main button says the same, so this one steps out of sight.
 */
export const replaceButtonFor = (sources: Record<string, PasteWords>) =>
  function replaceButton(ctx: Pick<FlowContext, "readyFiles" | "state">, hidden: boolean, flow: FlowApi | null, show: (dialog: ReactNode) => void): ReactNode {
    const change = changeFor(sources)(ctx.readyFiles, flow, show);
    return (
      change && (
        <Button variant="tool" size="sm" iconStart={<PlusIcon size={16} />} aria-haspopup="dialog" disabled={ctx.state === "processing"} className={cx("max-lg:size-11 max-lg:px-0 lg:shadow-tool-lift", hidden && "invisible")} onClick={change.open} data-testid="source-change">
          <span className="max-lg:sr-only">{change.label}</span>
        </Button>
      )
    );
  };
