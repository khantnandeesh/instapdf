"use client";
import "./stamp.css";
import type { ReactNode } from "react";
import { StampLayer } from "@/components/page-edit/StampLayer";
import type { PageDecoration, ToolOutput } from "@/components/tool-flow/types";
import { ColourSwatch } from "@/components/ui/ColourSwatch";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { STAMP_FONTS, STAMP_LINE_HEIGHT, stampObjects, type BatesRun, type Stamp, type StampFont, type TextStyle, type TokenValues } from "@/lib/pdf/stamp";
import { USER_ERROR } from "@/lib/pdf/user-error";
import { runInWorker } from "@/lib/pdf/worker-client";
import type { FlowTool } from "@/tools/registry";
import type { PageSpot, PickedSource } from "@/components/page-select/PickPagesFlow";
import { stampCopy as c } from "./copy";

/** The look of stamped text, as the options keep it (sizes are the Select's text). */
export type StyleState = { font: StampFont; size: string; colour: string; bold: boolean };

export const LINE_SIZES = ["6", "7", "8", "9", "10", "11", "12", "13", "14", "16", "18", "20", "22", "24", "26", "28"];
export const MARK_SIZES = ["12", "18", "24", "36", "48", "60", "72", "96", "144"];
export const MARGINS = { narrow: 18, normal: 30, wide: 48 } as const;
export type Margin = keyof typeof MARGINS;
export const MARGIN_OPTIONS = (Object.keys(MARGINS) as Margin[]).map((value) => ({ value, label: c.margins[value] }));
/** From the edge, or on a strip of its own: the page grows at that edge, and what is on it is not covered. */
export type Edge = Margin | "room";
export const EDGE_OPTIONS = [...MARGIN_OPTIONS, { value: "room" as const, label: c.room }];
export const isEdge = (v: unknown): v is Edge => typeof v === "string" && (Object.hasOwn(MARGINS, v) || v === "room");
export const edgePoints = (edge: Edge) => MARGINS[edge === "room" ? "normal" : edge];
/** The room lines need when the page grows for them: the line, and its distance from the edge once more. */
export function roomFor(edge: Edge, size: string, at: { top: boolean; bottom: boolean }): { top: number; bottom: number } | undefined {
  if (edge !== "room") return undefined;
  const points = Math.round((Number(size) || 10) * STAMP_LINE_HEIGHT + edgePoints(edge));
  return { top: at.top ? points : 0, bottom: at.bottom ? points : 0 };
}
const COLOUR_OPTIONS = Object.entries(c.colours).map(([value, label]) => ({ value, label }));
const HEX = /^#[0-9a-f]{6}$/;

/** The first number as typed: a whole number from 0 to 99999, or null. */
export const firstNumber = (text: string): number | null => (/^\d{1,5}$/.test(text.trim()) ? Number(text.trim()) : null);
/** Where the count starts. Marked when it cannot be read; the waiting button says why. */
export function FirstNumberField({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  return <TextInput id={id} label={c.first} value={value} maxLength={5} inputMode="numeric" invalid={firstNumber(value) === null} onChange={onChange} />;
}

export const textStyle = (s: StyleState): TextStyle => ({ font: s.font, size: Number(s.size) || 12, color: s.colour, bold: s.bold });

/** What a remembered style may hold: anything else falls back to the default. */
export function checkStyle(s: Record<string, unknown>, sizes: readonly string[] | ((size: string) => boolean), /** Any colour, where the tool has the square that picks one; else only the named ones. */ anyColour = true): Partial<StyleState> {
  return {
    ...(STAMP_FONTS.some((f) => f.value === s.font) ? { font: s.font as StampFont } : {}),
    ...(typeof s.size === "string" && (typeof sizes === "function" ? sizes(s.size) : sizes.includes(s.size)) ? { size: s.size } : {}),
    ...(typeof s.colour === "string" && (anyColour ? HEX.test(s.colour) : Object.hasOwn(c.colours, s.colour)) ? { colour: s.colour } : {}),
    ...(typeof s.bold === "boolean" ? { bold: s.bold } : {}),
  };
}

/** The font choices: each face, plain and bold (one control instead of a face and a switch). */
const FACE_OPTIONS = STAMP_FONTS.flatMap((f) => [
  { value: f.value as string, label: f.label },
  { value: `${f.value}-bold`, label: `${f.label}, bold` },
]);

/** The controls of a text style, two to a row. `where` keeps the ids apart when the panel and the sheet both hold them; `beside` shares the colour's row. */
export function StyleFields({ where, style, sizes, sizeField, onChange, beside, colour = true, oneRow }: { /** Stands in for the list of sizes (Watermark: a field for any size). */ sizeField?: ReactNode; where: string; style: StyleState; sizes: readonly string[]; onChange: (patch: Partial<StyleState>) => void; beside?: ReactNode; colour?: boolean; /** All three on one row, where the panel has no room for two (Bates numbers). */ oneRow?: boolean }) {
  return (
    <div className={oneRow ? "ip-style-row" : "grid grid-cols-2 gap-2.5"}>
      <Select
        id={`stamp-font-${where}`}
        label={c.font}
        value={`${style.font}${style.bold ? "-bold" : ""}`}
        options={FACE_OPTIONS}
        onChange={(v) => onChange({ font: v.replace(/-bold$/, "") as StampFont, bold: v.endsWith("-bold") })}
      />
      {sizeField ?? <Select id={`stamp-size-${where}`} label={c.size} value={style.size} options={sizes.map((v) => ({ value: v, label: oneRow ? v : `${v} pt` }))} onChange={(size) => onChange({ size })} />}
      {colour && oneRow && <Select id={`stamp-colour-${where}`} label={c.colour} value={style.colour} options={COLOUR_OPTIONS} onChange={(colour) => onChange({ colour })} />}
      {colour && !oneRow && (
        // A named colour from the list, or any colour from the square beside it (the list then says "Your own").
        // The pair takes the whole row, so every name is read whole.
        <div className="col-span-2 flex min-w-0 items-end gap-2">
          <div className="min-w-0 flex-1">
            <Select
              id={`stamp-colour-${where}`}
              label={c.colour}
              value={style.colour}
              options={Object.hasOwn(c.colours, style.colour) ? COLOUR_OPTIONS : [...COLOUR_OPTIONS, { value: style.colour, label: c.ownColour }]}
              onChange={(colour) => onChange({ colour })}
            />
          </div>
          <ColourSwatch id={`stamp-swatch-${where}`} label={c.pickColour} value={style.colour} onChange={(colour) => onChange({ colour })} />
        </div>
      )}
      {beside}
    </div>
  );
}

const today = () => new Date().toLocaleDateString(undefined, { dateStyle: "medium" });
const baseName = (name: string) => name.replace(/\.pdf$/i, "");

/** A picture for a watermark: its bytes for the file, a URL for the preview, and its size. */
export type StampImage = { bytes: Uint8Array; mime: "image/png" | "image/jpeg"; url: string; width: number; height: number };

/** asset → preview URL, for StampLayer. */
export const urlsOf = (images: Record<string, StampImage> | undefined) => (images && Object.keys(images).length ? Object.fromEntries(Object.entries(images).map(([asset, p]) => [asset, p.url])) : undefined);

/**
 * The two things every stamping tool needs: the preview on each page tile and the run. `stamps`
 * returns what to draw (from the live options) or a sentence saying what is missing.
 */
/** What a tool that counts across files adds (Bates numbering): the run's settings, and the values a page's preview shows. */
export type Counted = { job: () => { namePrefix?: string; bates: BatesRun; room?: { top: number; bottom: number } } | null; preview: (spot: PageSpot) => Partial<TokenValues> };

export function stampFlow(tool: FlowTool, stamps: () => Stamp[] | string, first: () => number, /** The pictures the stamps name, by asset. */ images?: () => Record<string, StampImage>, counted?: Counted, /** A strip added to the pages for the lines (page numbers, headers and footers). */ room?: () => { top: number; bottom: number } | undefined) {
  const decorate = (applies: boolean, spot: PageSpot): Partial<PageDecoration> => {
    const list = stamps();
    const size = spot.file.pages?.[spot.index];
    if (!applies || typeof list === "string" || !size) return {};
    const page = { w: size.width, h: size.height };
    const objects = stampObjects({ id: "p", view: [0, 0, page.w, page.h], baseRotate: 0 }, list, { n: first() + spot.order, total: first() + spot.count - 1, file: baseName(spot.file.name), date: today(), ...counted?.preview(spot) });
    return { overlay: <StampLayer page={page} objects={objects} images={urlsOf(images?.())} /> };
  };
  const run = async (sources: PickedSource[], signal: AbortSignal, onProgress: (fraction: number) => void): Promise<ToolOutput> => {
    const list = stamps();
    if (typeof list === "string") throw new Error(USER_ERROR + list);
    const pictures = Object.entries(images?.() ?? {});
    const out = await runInWorker(
      {
        kind: "stamp",
        zipName: tool.flow.outputName?.(sources.map((s) => s.name)) ?? "",
        stamps: list,
        first: first(),
        date: today(),
        assets: pictures.length ? Object.fromEntries(pictures.map(([asset, p]) => [asset, { bytes: p.bytes, mime: p.mime }])) : undefined,
        room: room?.(),
        ...counted?.job(),
        files: sources.map((s) => ({ name: s.name, source: s.source, password: s.password, pages: s.pages })),
      },
      { signal, onProgress },
    );
    return { name: out.name, type: out.type, blob: out.blob, size: out.blob.size, pageCount: out.pageCount, entries: out.entries, wasEncrypted: out.wasEncrypted, warnings: out.warnings };
  };
  return { decorate, run };
}

export { Group } from "@/components/page-select/OptionGroup";
