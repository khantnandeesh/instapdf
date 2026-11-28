"use client";
import { useId, useState } from "react";
import { AreaDialog } from "@/components/page-edit/AreaDialog";
import type { FlowApi, LoadedFile } from "@/components/tool-flow/types";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { TextInput } from "@/components/ui/TextInput";
import type { Area } from "@/lib/pdf/area";
import { cutArea, cutOf, SIDES, type CutSide } from "@/lib/pdf/page-shape-options";
import { cropCopy as c } from "./copy";

const MM = 25.4 / 72;
const shown = (mm: number) => String(Math.round(mm * 10) / 10);

/**
 * Crop (spec F8 §3): the person drags a box around what should stay, or types how much to cut from
 * each side; the line under the page says how big the result is. One box for every page, or a box
 * for each page of a single file.
 */
export function CropAreaDialog({
  areaOf,
  onChange,
  onFit,
  fitting,
  fitAll,
  each,
  onEach,
  ...rest
}: {
  open: boolean;
  onClose: () => void;
  file: LoadedFile | undefined;
  api: FlowApi | null;
  /** The box on a page: the page's own, or the one every page shares. */
  areaOf: (index: number) => Area;
  onChange: (area: Area, index: number) => void;
  /** Sets the box to the content: of the page shown when each page has its own box, else of every page. */
  onFit: (index: number) => void;
  fitting: boolean;
  /** The fit button fits every page of every file (one box for all, more than one page). */
  fitAll: boolean;
  /** Each page has its own box. Undefined when that is not on offer (several files, or a single page). */
  each: boolean | undefined;
  onEach: (on: boolean, index: number) => void;
}) {
  const id = useId();
  // What is being typed in one field, and the cut it stood for: shown until the box moves some other way.
  // `bad`: the text is not a cut the page allows, so the box did not move.
  const [draft, setDraft] = useState<{ index: number; side: CutSide; text: string; mm: number; bad: boolean } | null>(null);
  const close = rest.onClose;
  return (
    <AreaDialog
      {...rest}
      onClose={() => {
        setDraft(null);
        close();
      }}
      area={areaOf}
      onChange={onChange}
      reserve={410}
      title={c.dialogTitle}
      help={each ? c.eachOn : c.dialogHelp}
      areaLabel={c.areaLabel}
      status={(index) => {
        const page = rest.file?.pages?.[index];
        const area = areaOf(index);
        if (fitting) return c.fitting;
        if (draft?.bad && draft.index === index) return c.badCut(c.side[draft.side]);
        return page ? c.result(Math.round(page.width * area.w * MM), Math.round(page.height * area.h * MM)) : "";
      }}
      action={(index) => (
        // Not `disabled` while it measures: that would drop the keyboard focus; the status line says what is going on.
        <Button variant="ghost" aria-disabled={fitting || undefined} onClick={() => !fitting && onFit(index)} data-testid="fit-content">
          {fitAll ? c.fitAll : c.fit}
        </Button>
      )}
      controls={(index) => {
        const page = rest.file?.pages?.[index];
        if (!page) return null;
        const area = areaOf(index);
        const cut = cutOf(area, page);
        return (
          <div role="group" aria-labelledby={`${id}-cut`} className="w-full min-w-0">
            {/* The legend and the switch share one line, so the page keeps the height. */}
            <div className="mb-0.5 flex min-h-11 items-center justify-between gap-3">
              <span id={`${id}-cut`} className="text-sm font-semibold whitespace-nowrap text-ink">
                {c.cut}
              </span>
              {each !== undefined && <Switch id={`${id}-each`} label={c.each} checked={each} onChange={(on) => onEach(on, index)} className="text-sm whitespace-nowrap" />}
            </div>
            <div className="grid grid-cols-4 gap-2">
              {SIDES.map((side) => {
                const mm = cut[side] * MM;
                const mine = draft && draft.index === index && draft.side === side && Math.abs(draft.mm - mm) < 0.06 ? draft : null;
                const typed = mine ? mine.text : shown(mm);
                return (
                  <TextInput
                    key={side}
                    id={`${id}-${side}`}
                    label={c.side[side]}
                    value={typed}
                    maxLength={7}
                    inputMode="decimal"
                    invalid={mine?.bad}
                    onChange={(text) => {
                      const next = cutArea(area, page, side, text);
                      setDraft({ index, side, text, mm: next ? cutOf(next, page)[side] * MM : mm, bad: !next });
                      if (next) onChange(next, index);
                    }}
                  />
                );
              })}
            </div>
          </div>
        );
      }}
    />
  );
}
