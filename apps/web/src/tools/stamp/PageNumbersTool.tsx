"use client";
import { useRemembered } from "@/components/page-select/hooks";
import { MoreOptions } from "@/components/page-select/MoreOptions";
import { Select } from "@/components/ui/Select";
import { NUMBER_FORMATS, numberTemplate, PLACES, type NumberFormat, type Place, type Stamp } from "@/lib/pdf/stamp";
import { flowTool } from "@/tools/registry";
import { PickPagesFlow } from "@/tools/to-image/PickPagesFlow";
import { numbersCopy as c, stampCopy as sc } from "./copy";
import { checkStyle, EDGE_OPTIONS, edgePoints, firstNumber, FirstNumberField, Group, isEdge, LINE_SIZES, roomFor, stampFlow, StyleFields, textStyle, type Edge, type StyleState } from "./shared";

const tool = flowTool("add-page-numbers");

type Remembered = StyleState & { place: Place; format: NumberFormat; first: string; margin: Edge };
const defaults: Remembered = { place: "bottom-center", format: "n", first: "1", margin: "normal", font: "arimo", size: "11", colour: "#000000", bold: false };
const check = (s: Record<string, unknown>): Partial<Remembered> => ({
  ...checkStyle(s, LINE_SIZES),
  ...(PLACES.includes(s.place as Place) ? { place: s.place as Place } : {}),
  ...(NUMBER_FORMATS.some((f) => f.value === s.format) ? { format: s.format as NumberFormat } : {}),
  ...(typeof s.first === "string" && s.first.length <= 5 ? { first: s.first } : {}),
  ...(isEdge(s.margin) ? { margin: s.margin } : {}),
});
const PLACE_OPTIONS = PLACES.map((value) => ({ value, label: sc.place[value] }));
const FORMAT_OPTIONS = NUMBER_FORMATS.map((f) => ({ value: f.value, label: f.sample }));

const stampsOf = (o: Remembered): Stamp[] => [{ kind: "line", place: o.place, text: numberTemplate(o.format), style: textStyle(o), margin: edgePoints(o.margin) }];

/**
 * Page numbers (spec F9 §1): a number on every page, or on the picked ones, counted from the first
 * number. The pages show the numbers as they will be.
 */
export function PageNumbersTool() {
  const [opts, setOpts, optsLive] = useRemembered(tool.slug, defaults, check);
  const flow = stampFlow(
    tool,
    () => (firstNumber(optsLive.current.first) === null ? sc.needsFirst : stampsOf(optsLive.current)),
    () => firstNumber(optsLive.current.first) ?? 1,
    undefined,
    undefined,
    () => roomFor(optsLive.current.margin, optsLive.current.size, { top: optsLive.current.place.startsWith("top"), bottom: optsLive.current.place.startsWith("bottom") }),
  );
  const changed = (Object.keys(defaults) as (keyof Remembered)[]).filter((k) => k !== "place" && opts[k] !== defaults[k]).length;
  const position = (where: string) => <Select id={`numbers-place-${where}`} label={c.position} hideLabel={where === "bar"} value={opts.place} options={PLACE_OPTIONS} onChange={(place) => setOpts({ place })} />;
  const margin = (where: string) => <Select id={`numbers-margin-${where}`} label={sc.margin} value={opts.margin} options={EDGE_OPTIONS} onChange={(margin) => setOpts({ margin })} />;
  const look = (where: string) => (
    <Group title={sc.stepLook}>
      <div className="grid grid-cols-2 gap-2.5">
        <Select id={`numbers-format-${where}`} label={c.format} value={opts.format} options={FORMAT_OPTIONS} onChange={(format) => setOpts({ format })} />
        <FirstNumberField id={`numbers-first-${where}`} value={opts.first} onChange={(first) => setOpts({ first })} />
      </div>
      <StyleFields where={where} style={opts} sizes={LINE_SIZES} onChange={setOpts} beside={where === "more" ? margin(where) : undefined} />
    </Group>
  );
  return (
    <PickPagesFlow
      tool={tool}
      verb="numbered"
      gridHint={sc.gridHint}
      primaryLabel={c.primary}
      canRun={() => (firstNumber(opts.first) === null ? sc.needsFirst : true)}
      decorate={flow.decorate}
      run={flow.run}
      renderMore={(ctx) => <MoreOptions changed={changed} disabled={ctx.disabled} content={{ extra: look("more") }} />}
      renderOptions={() => (
        <div className="flex min-w-0 items-center gap-3 dock-bar:flex-1">
          <div className="flex min-w-0 flex-col gap-3.5 dock-bar:flex-1">
            <div>
              {position("bar")}
            </div>
          </div>
        </div>
      )}
    />
  );
}
