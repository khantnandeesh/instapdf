"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/Button";
import type { PasteParts } from "./PasteDialog";

/** Text pasted on the page for one source: the dialog opens on it. `n` counts the pastes, so each mounts the dialog anew. */
type Pasted<K> = { source: K; text: string; n: number };

/**
 * One source's button under the picker, and its dialog once the part is there. The button shows the
 * shared spinner while the part is on its way.
 */
function PasteSource<K extends string>({ button, source, parts, open, pasted, onOpen, onClose, onFile }: { button: string; source: K; parts: PasteParts<K> | null; open: boolean; pasted: Pasted<K> | null; onOpen: () => void; onClose: () => void; onFile: (file: File, trigger: HTMLElement | null, run?: boolean) => void }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const mine = pasted?.source === source ? pasted : null;
  // The dialog mounts anew only at a paste of its own: one that went to the other source leaves this one's text as it is.
  const [own, setOwn] = useState<number>();
  if (mine && mine.n !== own) setOwn(mine.n);
  return (
    <>
      <Button ref={trigger} variant="soft" aria-haspopup="dialog" busy={open && !parts} onClick={onOpen} className="max-lg:min-h-(--ip-tap-min)" data-testid={`paste-source-${source}`}>
        {button}
      </Button>
      {parts && <parts.PasteDialog key={own} words={parts.sources[source]} open={open} initial={mine?.text} pasted={!!mine} onClose={onClose} onFile={(file, run) => onFile(file, trigger.current, run)} returnFocusRef={trigger} />}
    </>
  );
}

/**
 * The other ways in beside a tool's file picker (ToolFlow `pickerExtra`): typed or pasted text becomes a
 * file. One button per source, side by side, wrapping where the card is narrow. The buttons are all of
 * it that a page loads at first; the dialog they open, the checks and each source's words
 * (PasteDialog.tsx, `PasteWords`) come with `load` at the first press, in one lazy part for every source
 * the tool has (HTML to PDF: pasted code, a web address). A dialog hands the flow a `File` through the
 * same intake as a picked one (`onFile`; `run` when its filled button made it), so the tool's limits,
 * its job and the result's name are the file's. The dialogs stay mounted, so each can fade out and its
 * text is still there at the next opening.
 *
 * Paste anywhere (docs/specs/f14-html-to-pdf.md §4.3): while these buttons are on the page (the empty
 * card) and focus is in no field, pasted text opens the dialog of the source that takes it
 * (`PasteWords.takes`), with the text in. The check comes with the lazy part, asked for at that paste;
 * text no source takes opens nothing, and a paste sends nothing. Pasted files are the flow's own.
 */
export function PasteSources<K extends string>({ buttons, load, onFile }: { /** Each source's button words, in the order shown. */ buttons: Record<K, string>; load: () => Promise<PasteParts<K>>; onFile: (file: File, trigger: HTMLElement | null, run?: boolean) => void }) {
  const [open, setOpen] = useState<K | null>(null);
  const [parts, setParts] = useState<PasteParts<K> | null>(null);
  const [pasted, setPasted] = useState<Pasted<K> | null>(null);
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData("text/plain");
      if (!text || e.clipboardData?.files.length || (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable], dialog"))) return;
      void load().then(
        (got) => {
          const source = (Object.keys(got.sources) as K[]).find((key) => got.sources[key].takes?.(text));
          if (!source) return;
          // In a task of its own: with the part already here this runs before the browser's own paste, which would then land in the dialog's field as well and put the text in twice.
          setTimeout(() => {
            setParts(got);
            setPasted((last) => ({ source, text, n: (last?.n ?? 0) + 1 }));
            setOpen(source);
          });
        },
        () => {},
      );
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [load]);
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {(Object.keys(buttons) as K[]).map((source) => (
        <PasteSource
          key={source}
          button={buttons[source]}
          source={source}
          parts={parts}
          open={open === source}
          pasted={pasted}
          onOpen={() => {
            setOpen(source);
            // A part that did not arrive closes again (the spinner goes) and is asked for at the next press.
            void load().then(setParts, () => setOpen(null));
          }}
          onClose={() => setOpen(null)}
          onFile={onFile}
        />
      ))}
    </div>
  );
}
