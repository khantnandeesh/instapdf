"use client";
import dynamic from "next/dynamic";
import { useEffect, useId, useRef, useState, type ComponentType, type ReactNode, type RefObject } from "react";
import { Button } from "../ui/Button";
import { TextArea } from "../ui/TextArea";
import { TextInput } from "../ui/TextInput";
import { cx } from "../ui/cx";
import type { FlowApi, ProcessError, ReadyFile } from "./types";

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
  confirm: string;
  /** One line (a web address) in place of the text box. Enter confirms. */
  line?: boolean;
  /** The text as the file to hand to the flow, or the words to show in the hint's place (an empty field, text that is not what the source takes). */
  make: (text: string) => File | string;
  /** Each time the dialog opens: what this source's job needs started ahead of it (the service that loads a web page). Nothing of the visitor's goes with it. */
  opened?: () => void;
  /**
   * A failed run that only other text can mend (`offerChangeFor`): the main button's words, and the text
   * of a file this source made (`undefined` for any other file), so the dialog opens on it again.
   */
  change?: string;
  textOf?: (file: { source: Blob }) => Promise<string> | undefined;
};

export type PasteDialogProps = {
  words: PasteWords;
  open: boolean;
  onClose: () => void;
  onFile: (file: File) => void;
  /** The text the field starts with. */
  initial?: string;
  returnFocusRef?: RefObject<HTMLElement | null>;
  /** Where focus goes at closing when what opened the dialog is gone (the failure's button, once the file made here has replaced the failed one). */
  fallbackFocus?: () => HTMLElement | null;
};

/** What `PasteSource` loads at the first press: this dialog and each of the tool's sources by name. */
export type PasteParts<K extends string = string> = { PasteDialog: ComponentType<PasteDialogProps>; sources: Record<K, PasteWords> };

/** Long enough that no address or line is cut short without a word: what is too long is `make`'s to refuse. */
const LINE_MAX = 8192;

/**
 * The dialog behind `PasteSource`: one field (a text box, or one line), the source's hint, and a confirm
 * step that asks the source for the file (`PasteWords.make`). Text that makes no file adds nothing and
 * says why in the hint's place. Ctrl or Cmd with Enter confirms from the text box, Enter from the one
 * line; Escape and Cancel keep the text for the next opening, and so does a file the flow turns away
 * (pasted code over the tool's size limit is still in the box to cut down). The text is never cleared
 * here: a file the flow takes ends the empty state, and the source's button goes with it.
 */
export function PasteDialog({ words, open, onClose, onFile, initial = "", returnFocusRef, fallbackFocus }: PasteDialogProps) {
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
  const box = useRef<HTMLTextAreaElement>(null);
  const line = useRef<HTMLInputElement>(null);
  const field = words.line ? line : box;
  const id = useId();
  const confirm = () => {
    const made = words.make(text);
    if (typeof made === "string") {
      setProblem(made);
      return void field.current?.focus();
    }
    onClose();
    onFile(made);
  };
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
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={confirm} data-testid="paste-confirm">
            {words.confirm}
          </Button>
        </>
      }
    >
      {words.line ? <TextInput ref={line} type="url" inputMode="url" maxLength={LINE_MAX} onEnter={confirm} {...shared} /> : <TextArea ref={box} code onSubmit={confirm} className="h-[min(46dvh,320px)]" {...shared} />}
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

/** One per failure, as the dialog's `key`: each failure's dialog is mounted anew, on that failure's text. */
let failures = 0;

/**
 * A run failed on a file one of these sources made, in a way the same text would meet again
 * (`ProcessError.otherFile`): the failure then names the source's own way out, its `change` words and its
 * dialog opened on the text that failed, in place of "Replace file" and the file picker. `show` puts the
 * dialog on the page (the tool keeps the last one mounted); the file made there takes the failed one's place in `flow`.
 */
export const offerChangeFor =
  (sources: Record<string, PasteWords>) =>
  async (error: unknown, files: ReadyFile[], flow: FlowApi | null, show: (dialog: ReactNode) => void): Promise<void> => {
    const failure = error as ProcessError | null;
    const [file] = files;
    if (!failure?.otherFile || !file || !flow) return;
    for (const words of Object.values(sources)) {
      const text = words.change ? await words.textOf?.(file) : undefined;
      if (text === undefined) continue;
      const onFile = (next: File) => {
        flow.removeFiles(files.map((f) => f.id));
        void flow.intake([next], null);
      };
      // The tool keeps the dialog of the failure before this one mounted, closed, on its own text: a new key
      // puts this failure's in its place, so the first press opens it and the field holds the text that failed now.
      const key = ++failures;
      let tick = 0;
      // The button that opened the dialog goes with the failure once another address is in: focus then goes to the flow's own control (the toolbar's picker).
      failure.otherFile = { label: words.change!, open: () => show(<PasteAgain key={key} tick={++tick} words={words} initial={text} onFile={onFile} fallbackFocus={flow.fallbackFocus} />) };
      return;
    }
  };
