"use client";
import { useRemembered } from "@/components/page-select/hooks";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { PLACES, type Place, type Stamp } from "@/lib/pdf/stamp";
import { flowTool } from "@/tools/registry";
import { PickPagesFlow } from "@/components/page-select/PickPagesFlow";
import { headerCopy as c, stampCopy as sc } from "./copy";
import { checkStyle, EDGE_OPTIONS, edgePoints, firstNumber, FirstNumberField, Group, isEdge, LINE_SIZES, roomFor, stampFlow, StyleFields, textStyle, type Edge, type StyleState } from "./shared";

const tool = flowTool("pdf-header-footer");

type Texts = Record<Place, string>;
type Remembered = StyleState & Texts & { margin: Edge; first: string };
const empty = Object.fromEntries(PLACES.map((p) => [p, ""])) as Texts;
/** The line most headers are: the row's own field. */
const ROW_LINE: Place = "top-center";
const defaults: Remembered = { ...empty, margin: "normal", first: "1", font: "arimo", size: "10", colour: "#000000", bold: false };
/** What More options counts and resets: everything remembered but the row's own line. */
const BEHIND = (Object.keys(defaults) as (keyof Remembered)[]).filter((k) => k !== ROW_LINE);
const MAX = 120;
const check = (s: Record<string, unknown>): Partial<Remembered> => ({
  ...checkStyle(s, LINE_SIZES),
  ...Object.fromEntries(PLACES.filter((p) => typeof s[p] === "string" && (s[p] as string).length <= MAX).map((p) => [p, s[p]])),
  ...(isEdge(s.margin) ? { margin: s.margin } : {}),
  ...(typeof s.first === "string" && s.first.length <= 5 ? { first: s.first } : {}),
});

const stampsOf = (o: Remembered): Stamp[] | string => {
  const lines = PLACES.filter((p) => o[p].trim()).map((place): Stamp => ({ kind: "line", place, text: o[place], style: textStyle(o), margin: edgePoints(o.margin) }));
  if (!lines.length) return c.needs;
  // The first number matters only to a line that counts pages.
  const counts = PLACES.some((p) => /\{(n|total|roman|ROMAN)\}/.test(o[p]));
  return counts && firstNumber(o.first) === null ? sc.needsFirst : lines;
};
type Side = "left" | "center" | "right";

/**
 * Header and footer (spec F9 §2): up to six lines, one for each corner and the middle of the top and
 * bottom edges. {n}, {total}, {file} and {date} are filled in on each page.
 */
export function HeaderFooterTool() {
  const [opts, setOpts, optsLive] = useRemembered(tool.slug, defaults, check);
  const flow = stampFlow(
    tool,
    () => stampsOf(optsLive.current),
    () => firstNumber(optsLive.current.first) ?? 1,
    undefined,
    undefined,
    () => {
      const o = optsLive.current;
      const at = (edge: string) => PLACES.some((p) => p.startsWith(edge) && o[p].trim());
      return roomFor(o.margin, o.size, { top: at("top"), bottom: at("bottom") });
    },
  );
  // More options counts and resets what only it holds: the look (margin, first number, font, size, colour,
  // bold) and the five lines that are nowhere else, so a footer remembered from another visit shows on the
  // button. The line in the row is the row's own, at every width: Reset options leaves it (spec U3 section 3).
  const changed = BEHIND.filter((k) => (typeof opts[k] === "string" ? (opts[k] as string).trim() : opts[k]) !== defaults[k]).length;
  const field = (where: string, place: Place) => {
    const [edge, side] = place.split("-") as ["top" | "bottom", Side];
    return (
      <TextInput
        key={place}
        id={`hf-${place}-${where}`}
        label={c.field(edge === "top" ? c.header : c.footer, c.slot[side])}
        hideLabel
        placeholder={where === "bar" ? c.field(c.header, c.slot[side]) : c.slot[side]}
        value={opts[place]}
        maxLength={MAX}
        onChange={(v) => setOpts({ [place]: v })}
      />
    );
  };
  const rest = (where: string) => (
    <>
      <Group title={c.header}>
        <div className="ip-stamp-three">{PLACES.slice(0, 3).map((p) => field(where, p))}</div>
      </Group>
      <Group title={c.footer}>
        <div className="ip-stamp-three">{PLACES.slice(3).map((p) => field(where, p))}</div>
        <p className="ip-stamp-hint">{c.tokens}</p>
      </Group>
      <Group title={sc.stepLook}>
        <StyleFields
          where={where}
          style={opts}
          sizes={LINE_SIZES}
          onChange={setOpts}
          beside={
            <>
              <Select id={`hf-margin-${where}`} label={sc.margin} value={opts.margin} options={EDGE_OPTIONS} onChange={(margin) => setOpts({ margin })} />
              {/* Where {n} starts: a file that follows a cover or another part counts on from there. */}
              <FirstNumberField id={`hf-first-${where}`} value={opts.first} onChange={(first) => setOpts({ first })} />
            </>
          }
        />
      </Group>
    </>
  );
  const status = stampsOf(opts);
  return (
    <PickPagesFlow
      tool={tool}
      verb="changed"
      gridHint={sc.gridHint}
      primaryLabel={c.primary}
      canRun={() => (typeof status === "string" ? status : true)}
      decorate={flow.decorate}
      run={flow.run}
      more={() => ({ changed, reset: () => setOpts(Object.fromEntries(BEHIND.map((k) => [k, defaults[k]]))), content: { extra: rest("more") } })}
      renderOptions={() => (
        <div className="flex min-w-0 items-center gap-3 dock-bar:flex-1">
          {/* The bar holds the line most headers are; the panel lists all six. */}
          <div className="flex min-w-0 flex-col gap-3.5 dock-bar:flex-1">{field("bar", ROW_LINE)}</div>
        </div>
      )}
    />
  );
}
