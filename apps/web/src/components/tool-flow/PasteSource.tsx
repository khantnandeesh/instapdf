"use client";
import dynamic from "next/dynamic";
import { useId, useRef, useState } from "react";
import { Button } from "../ui/Button";
import { TextArea } from "../ui/TextArea";
import { cx } from "../ui/cx";

// The dialog opens only on a press: the shared lazy chunk the flow's other dialogs use.
const Dialog = dynamic(() => import("../ui/Dialog").then((m) => m.Dialog), { ssr: false });

/** What a tool says on its paste action: the button, the dialog and the file the text becomes. */
export type PasteWords = {
  button: string;
  title: string;
  /** The text box's name. */
  label: string;
  placeholder: string;
  /** Under the box: what happens to the text. */
  hint: string;
  /** In its place when the box is empty at the press. */
  empty: string;
  confirm: string;
  /** The file handed to the flow: its name and MIME type. */
  fileName: string;
  type: string;
};

/**
 * A second way in beside a tool's file picker (ToolFlow `pickerExtra`): typed or pasted text becomes a
 * file. The button opens a dialog with one text box; confirming hands the flow a `File` through the same
 * intake as a picked one, so the tool's limits, its upload and the result's name are the file's. An empty
 * box adds nothing and says so. Ctrl or Cmd with Enter confirms; Escape and Cancel keep the text for the
 * next opening, and so does a file the flow turns away (pasted code over the tool's size limit is still
 * in the box to cut down). The text is never cleared here: a file the flow takes ends the empty state,
 * and this, which lives on the empty card, goes with it.
 */
export function PasteSource({ words, onFile }: { words: PasteWords; onFile: (file: File, trigger: HTMLElement | null) => void }) {
  const [open, setOpen] = useState(false);
  // Mounted at the first press and kept, so the dialog can fade out and the text is still there next time.
  const [used, setUsed] = useState(false);
  const [text, setText] = useState("");
  const [missing, setMissing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const close = () => setOpen(false);
  const confirm = () => {
    if (!text.trim()) {
      setMissing(true);
      return void field.current?.focus();
    }
    close();
    onFile(new File([text], words.fileName, { type: words.type }), button.current);
  };
  return (
    <>
      <Button
        ref={button}
        variant="soft"
        aria-haspopup="dialog"
        onClick={() => {
          setUsed(true);
          setMissing(false);
          setOpen(true);
        }}
        className="max-lg:min-h-(--ip-tap-min)"
        data-testid="paste-source"
      >
        {words.button}
      </Button>
      {used && (
        <Dialog
          open={open}
          onClose={close}
          onCloseButton={close}
          title={words.title}
          wide
          initialFocusRef={field}
          returnFocusRef={button}
          footer={
            <>
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button variant="primary" onClick={confirm} data-testid="paste-confirm">
                {words.confirm}
              </Button>
            </>
          }
        >
          <TextArea
            ref={field}
            id={`${id}-text`}
            label={words.label}
            hideLabel
            code
            placeholder={words.placeholder}
            value={text}
            invalid={missing}
            describedBy={`${id}-hint`}
            onSubmit={confirm}
            onChange={(next) => {
              setText(next);
              setMissing(false);
            }}
            className="h-[min(46dvh,320px)]"
          />
          {/* Two lines of hint on a phone, one line of error: the taller of them is held, so the dialog keeps its height. */}
          <p id={`${id}-hint`} className={cx("min-h-10 text-sm sm:min-h-5", missing ? "font-semibold text-danger" : "text-muted")}>
            {missing ? words.empty : words.hint}
          </p>
        </Dialog>
      )}
    </>
  );
}
