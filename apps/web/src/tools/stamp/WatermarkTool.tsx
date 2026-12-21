"use client";
import { useEffect, useRef, useState } from "react";
import { useRemembered } from "@/components/page-select/hooks";
import { SpotPad } from "@/components/page-edit/SpotPad";
import { StampLayer } from "@/components/page-edit/StampLayer";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { PlusIcon } from "@/components/ui/icons";
import { useLiveState } from "@/components/ui/live-state";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { stampObjects, type Stamp, type WatermarkLayout } from "@/lib/pdf/stamp";
import { flowTool } from "@/tools/registry";
import { PickPagesFlow } from "@/components/page-select/PickPagesFlow";
import { stampCopy as sc, watermarkCopy as c } from "./copy";
import { markCopy as mc } from "./mark-copy";
import { checkStyle, Group, stampFlow, StyleFields, textStyle, urlsOf, type StampImage, type StyleState } from "./shared";

const tool = flowTool("watermark-pdf");

type Kind = "text" | "image";
/** One mark as the options hold it: every number as typed, so a half-typed value is kept and named. */
type Mark = StyleState & { id: string; kind: Kind; text: string; layout: WatermarkLayout; angle: string; opacity: string; imageSize: string; x: string; y: string };
type Remembered = { marks: Mark[] };
const MAX = 80;
/** Up to three marks in one run (say a word across the page, a logo in a corner and a line at the foot). */
const MAX_MARKS = 3;
const IDS = ["mark", "mark-2", "mark-3"];
const first: Mark = { id: IDS[0], kind: "text", text: "DRAFT", layout: "center", angle: "45", opacity: "30", imageSize: "50", x: "50", y: "50", font: "arimo", size: "72", colour: "#c0392b", bold: true };
/** A mark added to the first: small, level and in a corner, so the two do not sit on each other. */
const LOOK = ["layout", "angle", "opacity", "imageSize", "x", "y", "font", "size", "colour", "bold"] as const;
const another: Omit<Mark, "id"> = { ...first, text: "", layout: "bottom-right", angle: "0", opacity: "60", imageSize: "25", size: "18" };
const defaults: Remembered = { marks: [first] };

const whole = (text: string, min: number, max: number): number | null => (/^\d{1,3}$/.test(text.trim()) && Number(text) >= min && Number(text) <= max ? Number(text) : null);
/** The angle as typed: whole degrees from -180 to 180, or null. */
export const angleOf = (text: string): number | null => (/^-?\d{1,3}$/.test(text.trim()) && Math.abs(Number(text)) <= 180 ? Number(text) : null);
/** The strength as typed: a whole percentage from 5 to 100, or null. */
export const strengthOf = (text: string): number | null => whole(text, 5, 100);
/** The text size as typed: whole points from 6 to 300, or null. */
export const sizeOf = (text: string): number | null => whole(text, 6, 300);
const widthOf = (text: string) => whole(text, 5, 100);
const shareOf = (text: string) => whole(text, 0, 100);
/** The picture sizes this tool once remembered by name. */
const OLD_SIZES: Record<string, string> = { "0.25": "25", "0.5": "50", "0.8": "80" };

function checkMark(s: Record<string, unknown>): Partial<Mark> {
  const size = typeof s.imageSize === "string" ? (Object.hasOwn(OLD_SIZES, s.imageSize) ? OLD_SIZES[s.imageSize] : s.imageSize) : null;
  return {
    ...checkStyle(s, (v) => sizeOf(v) !== null),
    ...(s.kind === "text" || s.kind === "image" ? { kind: s.kind } : {}),
    ...(typeof s.text === "string" && s.text.length <= MAX ? { text: s.text } : {}),
    ...(typeof s.layout === "string" && Object.hasOwn(c.layouts, s.layout) ? { layout: s.layout as WatermarkLayout } : {}),
    ...(typeof s.angle === "string" && angleOf(s.angle) !== null ? { angle: s.angle } : {}),
    ...(typeof s.opacity === "string" && strengthOf(s.opacity) !== null ? { opacity: s.opacity } : {}),
    ...(size !== null && widthOf(size) !== null ? { imageSize: size } : {}),
    ...(typeof s.x === "string" && shareOf(s.x) !== null ? { x: s.x } : {}),
    ...(typeof s.y === "string" && shareOf(s.y) !== null ? { y: s.y } : {}),
  };
}
/** What was remembered: a list of marks, or the one mark this tool kept before it had a list. */
const check = (s: Record<string, unknown>): Partial<Remembered> => {
  const list = Array.isArray(s.marks) ? s.marks.filter((m): m is Record<string, unknown> => !!m && typeof m === "object").slice(0, MAX_MARKS) : [s];
  const marks = list.map((m, i) => ({ ...(i ? another : first), ...checkMark(m), id: IDS[i] }));
  return marks.length ? { marks } : {};
};

const KINDS: { value: Kind; label: string }[] = [
  { value: "text", label: c.text },
  { value: "image", label: c.image },
];
const options = <T extends string>(map: Record<T, string>) => (Object.keys(map) as T[]).map((value) => ({ value, label: map[value] }));
const LAYOUTS = options(c.layouts);
// Object keys that look like numbers come back sorted as numbers: the order is set here.
const ANGLES = ["0", "45", "-45", "90"].map((value) => ({ value, label: c.angles[value] }));
/** The named angles, and "Your own" while the degrees typed are none of them. */
const named = (angle: string) => {
  const n = angleOf(angle);
  return n !== null && Object.hasOwn(c.angles, String(n)) ? String(n) : null;
};
const anglesFor = (angle: string) => (named(angle) ? ANGLES : [...ANGLES, { value: angle, label: c.ownAngle }]);
/** The whole number a field starts with: "12.5" is 12, never 125 (eval G-23). */
const digits = (text: string) => /^\s*(\d*)/.exec(text)![1];

/** Reads a picked picture: PNG and JPG go in as they are, anything else the browser can draw becomes a PNG. */
export async function readStampImage(file: File): Promise<StampImage | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const { width, height } = bitmap;
    let blob: Blob = file;
    if (file.type !== "image/png" && file.type !== "image/jpeg") {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!png) return null;
      blob = png;
    }
    bitmap.close();
    if (!(width > 0 && height > 0)) return null;
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type === "image/jpeg" ? "image/jpeg" : "image/png", url: URL.createObjectURL(blob), width, height };
  } catch {
    return null;
  }
}

/** What one mark draws, or the sentence saying what it still needs. */
function stampOf(o: Mark, image: StampImage | undefined): Stamp | string {
  const [angle, strength] = [angleOf(o.angle), strengthOf(o.opacity)];
  if (angle === null) return c.needsAngle;
  if (strength === null) return c.needsOpacity;
  const [x, y] = [shareOf(o.x), shareOf(o.y)];
  if (o.layout === "custom" && (x === null || y === null)) return mc.needsSpot;
  const base = { opacity: strength / 100, angle, layout: o.layout, ...(o.layout === "custom" ? { at: { x: x! / 100, y: y! / 100 } } : {}) };
  if (o.kind === "text") {
    if (!o.text.trim()) return c.needsText;
    return sizeOf(o.size) === null ? mc.needsSize : { ...base, kind: "text", text: o.text, style: textStyle(o) };
  }
  if (!image) return c.needsImage;
  const width = widthOf(o.imageSize);
  return width === null ? mc.needsImageSize : { ...base, kind: "image", asset: o.id, width: image.width, height: image.height, scale: width / 100 };
}
/** Every mark's stamp, or what is missing: the mark in hand says it in full, another is named (the status line is short). */
function stampsOf(marks: readonly Mark[], images: Record<string, StampImage>, now = 0): Stamp[] | string {
  const all = marks.map((m) => stampOf(m, images[m.id]));
  const mine = all[now];
  if (typeof mine === "string") return mine;
  const other = all.findIndex((s) => typeof s === "string");
  return other < 0 ? (all as Stamp[]) : mc.notReady(other + 1);
}
/** The marks that are ready, for the pages: one unfinished mark does not hide the others (eval G-22). */
const readyOf = (marks: readonly Mark[], images: Record<string, StampImage>) => marks.map((m) => stampOf(m, images[m.id])).filter((s): s is Stamp => typeof s !== "string");
/** The pictures the marks in use name (a mark switched back to text keeps its picture, but the run leaves it out). */
const inUse = (marks: readonly Mark[], images: Record<string, StampImage>) => Object.fromEntries(marks.flatMap((m) => (m.kind === "image" && images[m.id] ? [[m.id, images[m.id]]] : [])));

/**
 * Watermark (spec F9 §3): up to three marks, each text or a picture, over every page or the picked
 * ones: centred, along an edge, at a spot of the reader's own or repeated, turned and see-through.
 * The pages show them as the file will have them.
 */
export function WatermarkTool() {
  const [opts, setOpts, optsLive] = useRemembered(tool.slug, defaults, check);
  const [images, setImages, imagesLive] = useLiveState<Record<string, StampImage>>({});
  const [at, setAt] = useState(0);
  const [bad, setBad] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const removals = useRef(0);
  // Every preview URL is given back when the tool closes; a replaced or removed one at once.
  useEffect(() => () => Object.values(imagesLive.current).forEach((p) => URL.revokeObjectURL(p.url)), [imagesLive]);
  const marks = opts.marks;
  const now = Math.min(at, marks.length - 1);
  const mark = marks[now];
  const set = (patch: Partial<Mark>) => setOpts({ marks: optsLive.current.marks.map((m, i) => (i === now ? { ...m, ...patch } : m)) });
  const flow = stampFlow(tool, () => stampsOf(optsLive.current.marks, imagesLive.current), () => 1, () => inUse(optsLive.current.marks, imagesLive.current));
  // The pages show the marks that are ready, whatever the run still waits for.
  const shown = stampFlow(tool, () => readyOf(optsLive.current.marks, imagesLive.current), () => 1, () => inUse(optsLive.current.marks, imagesLive.current));
  const status = stampsOf(marks, images, now);
  // What More options holds for the mark in hand, counted against that mark's own start (the first mark's, or a later one's).
  const start = now ? another : first;
  const changed = LOOK.filter((k) => mark[k] !== start[k]).length;
  const pick = async (file: File | undefined) => {
    if (!file) return;
    // The mark it was picked for: the reader may switch or remove marks while the picture is read.
    const [id, list] = [mark.id, removals.current];
    const read = await readStampImage(file);
    // A removal moves the later marks up a name: the picture would land on another mark, so it is let go.
    if (list !== removals.current || !optsLive.current.marks.some((m) => m.id === id)) return void (read && URL.revokeObjectURL(read.url));
    setBad(!read);
    if (!read) return;
    const old = imagesLive.current[id];
    if (old) URL.revokeObjectURL(old.url);
    setImages({ ...imagesLive.current, [id]: read });
  };
  const add = () => {
    setOpts({ marks: [...marks, { ...another, id: IDS[marks.length] }] });
    setAt(marks.length);
  };
  const remove = () => {
    // The marks after it move up one, and so do their pictures.
    removals.current++;
    const kept = marks.filter((_, i) => i !== now);
    const next: Record<string, StampImage> = {};
    kept.forEach((m, i) => images[m.id] && (next[IDS[i]] = images[m.id]));
    if (images[mark.id]) URL.revokeObjectURL(images[mark.id].url);
    setImages(next);
    setOpts({ marks: kept.map((m, i) => ({ ...m, id: IDS[i] })) });
    setAt(Math.max(0, now - 1));
  };
  const what =
    mark.kind === "text" ? (
      <TextInput id="mark-text-bar" label={c.textLabel} hideLabel value={mark.text} maxLength={MAX} onChange={(text) => set({ text })} className="min-w-0 flex-1" />
    ) : (
      <Button variant="secondary" onClick={() => input.current?.click()} data-testid="mark-image">
        {images[mark.id] ? c.change : c.choose}
      </Button>
    );
  const rest = (where: string, shape: { w: number; h: number }) => {
    const all = readyOf(marks, images);
    const spot = { x: (shareOf(mark.x) ?? 50) / 100, y: (shareOf(mark.y) ?? 50) / 100 };
    return (
      <Group title={sc.stepLook}>
        <div className="grid grid-cols-2 gap-2.5">
          <Select id={`mark-layout-${where}`} label={c.layout} value={mark.layout} options={LAYOUTS} onChange={(layout) => set({ layout })} />
          <Select id={`mark-angle-${where}`} label={c.angle} value={named(mark.angle) ?? mark.angle} options={anglesFor(mark.angle)} onChange={(angle) => set({ angle })} />
          {mark.layout === "custom" && (
            <>
              <TextInput id={`mark-x-${where}`} label={mc.fromLeft} value={mark.x} maxLength={3} inputMode="numeric" invalid={shareOf(mark.x) === null} onChange={(x) => set({ x: digits(x) })} />
              <TextInput id={`mark-y-${where}`} label={mc.fromTop} value={mark.y} maxLength={3} inputMode="numeric" invalid={shareOf(mark.y) === null} onChange={(y) => set({ y: digits(y) })} />
              <div className="col-span-2">
                <SpotPad page={shape} value={spot} label={mc.spot} valueText={(s) => mc.spotValue(Math.round(s.x * 100), Math.round(s.y * 100))} onChange={(s) => set({ x: String(Math.round(s.x * 100)), y: String(Math.round(s.y * 100)) })}>
                  {all.length > 0 && <StampLayer page={shape} objects={stampObjects({ id: "pad", view: [0, 0, shape.w, shape.h], baseRotate: 0 }, all, { n: 1, total: 1, file: "", date: "" })} images={urlsOf(inUse(marks, images))} />}
                </SpotPad>
              </div>
            </>
          )}
          {/* Any whole angle: the list names the usual four, the field beside it takes the rest. */}
          <TextInput id={`mark-degrees-${where}`} label={c.degrees} value={mark.angle} maxLength={4} invalid={angleOf(mark.angle) === null} onChange={(angle) => set({ angle })} />
          <TextInput id={`mark-opacity-${where}`} label={c.opacity} value={mark.opacity} maxLength={3} inputMode="numeric" invalid={strengthOf(mark.opacity) === null} onChange={(opacity) => set({ opacity: digits(opacity) })} />
          {mark.kind === "image" && (
            <div className="col-span-2">
              <TextInput id={`mark-image-size-${where}`} label={c.imageSize} value={mark.imageSize} maxLength={3} inputMode="numeric" invalid={widthOf(mark.imageSize) === null} onChange={(imageSize) => set({ imageSize: digits(imageSize) })} />
            </div>
          )}
        </div>
        {mark.kind === "text" && <StyleFields where={where} style={mark} sizes={[]} sizeField={<TextInput id={`stamp-size-${where}`} label={mc.sizePt} value={mark.size} maxLength={3} inputMode="numeric" invalid={sizeOf(mark.size) === null} onChange={(size) => set({ size: digits(size) })} />} onChange={set} />}
        {marks.length > 1 && (
          <Button variant="plain" size="sm" className="self-start" onClick={remove} data-testid="mark-remove">
            {mc.removeMark}
          </Button>
        )}
      </Group>
    );
  };
  return (
    <>
      <input ref={input} type="file" accept="image/*" hidden data-testid="mark-image-input" onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ""))} />
      <PickPagesFlow
        tool={tool}
        verb="watermarked"
        gridHint={sc.gridHint}
        primaryLabel={c.primary}
        canRun={() => (bad && mark.kind === "image" && !images[mark.id] ? c.badImage : typeof status === "string" ? status : true)}
        decorate={shown.decorate}
        run={flow.run}
        more={(ctx) => {
          const size = ctx.readyFiles[0]?.pages?.[0];
          return { changed, reset: () => set(Object.fromEntries(LOOK.map((k) => [k, start[k]]))), content: { extra: rest("more", size ? { w: size.width, h: size.height } : { w: 595, h: 842 }) } };
        }}
        renderOptions={() => (
          <div className="flex min-w-0 items-center gap-x-3 gap-y-2 max-sm:flex-wrap dock-bar:flex-1">
            <SegmentedControl look="tabs" label={c.kind} value={mark.kind} options={KINDS} onChange={(kind) => set({ kind })} className="shrink-0" />
            {/* On a phone the words get a row of their own, under the two switches. */}
            <div className={mark.kind === "text" ? "flex min-w-0 flex-1 max-sm:order-last max-sm:basis-full" : "flex min-w-0 max-sm:order-last max-sm:basis-full"}>{what}</div>
            <div className="flex shrink-0 items-center gap-1.5 max-sm:ml-auto">
              {marks.length > 1 && <SegmentedControl look="tabs" label={mc.marks} value={String(now)} options={marks.map((_, i) => ({ value: String(i), label: mc.markN(i + 1) }))} onChange={(i) => setAt(Number(i))} />}
              {marks.length < MAX_MARKS && <IconButton variant="soft" label={mc.addMark} icon={<PlusIcon size={16} />} onClick={add} data-testid="mark-add" />}
            </div>
          </div>
        )}
      />
    </>
  );
}
