"use client";
import { useRef, useState, type ReactNode } from "react";
import { Button } from "../ui/Button";
import type { PasteParts } from "./PasteDialog";

/**
 * Another way in beside a tool's file picker (ToolFlow `pickerExtra`): typed or pasted text becomes a
 * file. This is the button, and all of it that a page loads at first; the dialog it opens, the checks
 * and the source's words (PasteDialog.tsx, `PasteWords`) come with `load` at the first press, in one
 * lazy part for every source the tool has. Confirming hands the flow a `File` through the same intake
 * as a picked one, so the tool's limits, its job and the result's name are the file's.
 *
 * A tool with two sources (HTML to PDF: pasted code, a web address) uses it twice, with the same `load`.
 * The dialog is mounted at the first press and kept, so it can fade out and the text is still there at
 * the next opening.
 */
export function PasteSource<K extends string>({ button, source, load, onFile }: { /** The button's words. */ button: string; /** Which of the loaded sources this button opens. */ source: K; load: () => Promise<PasteParts<K>>; onFile: (file: File, trigger: HTMLElement | null) => void }) {
  const [open, setOpen] = useState(false);
  const [parts, setParts] = useState<PasteParts<K> | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={trigger}
        variant="soft"
        aria-haspopup="dialog"
        // The shared spinner while the dialog's part is on its way; a part that did not arrive closes again and drops it.
        busy={open && !parts}
        onClick={() => {
          setOpen(true);
          // A part that did not arrive is asked for again at the next press.
          void load().then(setParts, () => setOpen(false));
        }}
        className="max-lg:min-h-(--ip-tap-min)"
        data-testid={`paste-source-${source}`}
      >
        {button}
      </Button>
      {parts && <parts.PasteDialog words={parts.sources[source]} open={open} onClose={() => setOpen(false)} onFile={(file) => onFile(file, trigger.current)} returnFocusRef={trigger} />}
    </>
  );
}

/** Two or more sources under one picker: their buttons side by side, wrapping where the card is narrow. */
export function PasteSources({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap justify-center gap-2">{children}</div>;
}
