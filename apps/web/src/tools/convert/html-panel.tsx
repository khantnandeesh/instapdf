/**
 * Everything of HTML to PDF's that sits behind More options (spec f14-html-to-pdf.md §4.1,
 * §4.5, §4.6): the panel's body, each field's words, value list and check, the language tags, the row's
 * own margin length, and the job's `options` as they are put together from what is chosen. One lazy part,
 * asked for at the flow's first sign of intent (HtmlToPdfTool.tsx): none of it is in the page's first
 * load, which keeps the row's three selects and nothing else.
 */
import type { ReactNode } from "react";
import { pagesLoadFrom } from "@/components/legal/facts";
import { MmField, MmSlot } from "@/components/tool-flow/MmFields";
import { OptionColumn, OptionFields, OptionPair, PageSetup } from "@/components/tool-flow/OptionFields";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";
import { ToggleChip } from "@/components/ui/ToggleChip";
import { languageChoices } from "@/lib/intl/language-choices";
import { lengthOf, lengthText } from "@/lib/units/length-text";
import { pageSetupCopy as pageCopy } from "@/components/tool-flow/page-setup-copy";
import { HTML_LANGUAGES, HTML_LENGTHS, HTML_PAGE_DEFAULTS, HTML_PAGE_OPTIONS, type HtmlPageOptions } from "@/lib/jobs/html-options";

/** The options as the page remembers them: every value is text, and a length is kept as it was typed ("2,5"). */
export type HtmlOptions = Record<string, string>;

const words = {
  customMargin: "Custom",
  marginUnit: "Margin unit",
  styles: "Styles",
  print: "Print",
  screen: "Screen",
  pages: "Pages",
  paged: "Paged",
  long: "One long page",
  width: "Screen width",
  widthPx: "Screen width in pixels",
  widthRange: "320 to 3840 px",
  widthNeeds: "Screen width from 320 to 3840 px",
  lang: "Language",
  notices: "Skip common cookie notices",
  noticesHelp: "Leaves out notices from known consent services. A site's own notice can still show.",
  stamp: "Address and date",
  stampHelp: "Prints the page's address and today's date at the foot of every page.",
};
/** Each unit of the margin's length: its name, what the length may be, and what holds Convert back. */
const UNITS = {
  mm: { key: "marginMm", name: "Millimeters", field: "Margin in millimeters", range: "0 to 50 mm", needs: "Margin from 0 to 50 mm" },
  in: { key: "marginIn", name: "Inches", field: "Margin in inches", range: "0 to 2 in", needs: "Margin from 0 to 2 in" },
} as const;
type Unit = keyof typeof UNITS;
const MM_PER_IN = 25.4;
/** Four characters say every length a field takes ("12.5", "0.25", "3840"), so no thousands separator can be typed. */
const LENGTH_CHARS = 4;

type Chosen = "size" | "orientation" | "margin" | "styles" | "pages" | "width";
// The page words are Image to PDF's: one set of names for a page size, an orientation and a margin.
const CHOICE_LABELS: Record<Chosen, Record<string, string>> = {
  size: pageCopy.sizes,
  orientation: pageCopy.orientations,
  margin: { none: pageCopy.margins["0"], small: pageCopy.margins["36"], large: pageCopy.margins["72"], custom: words.customMargin },
  styles: { print: words.print, screen: words.screen },
  pages: { paged: words.paged, long: words.long },
  width: { auto: pageCopy.orientations.auto, "390": "Phone 390", "768": "Tablet 768", "1280": "Laptop 1280", "1920": "Desktop 1920", custom: words.customMargin },
} satisfies { [K in Chosen]: Record<HtmlPageOptions[K], string> };
const LABELS: Record<Chosen, string> = { size: pageCopy.size, orientation: pageCopy.orientation, margin: pageCopy.margin, styles: words.styles, pages: words.pages, width: words.width };
const choices = (key: Chosen) => (HTML_PAGE_OPTIONS[key] as readonly string[]).map((value) => ({ value, label: CHOICE_LABELS[key][value] }));
/** The fields a visitor sets, in the panel's order: the first six for every source, the rest for a web address. */
const FIELDS = ["size", "orientation", "margin", "styles", "pages", "width", "lang", "notices", "stamp"] as const;
const FOR_ALL = 6;
const LENGTHS = Object.keys(HTML_LENGTHS) as (keyof typeof HTML_LENGTHS)[];

const whole = (opts: HtmlOptions): HtmlOptions => ({ ...HTML_PAGE_DEFAULTS, ...opts });
const listed = (key: keyof HtmlPageOptions, value: unknown) => (HTML_PAGE_OPTIONS[key] as readonly unknown[]).includes(value);
const unitOf = (o: HtmlOptions): Unit => (o.marginUnit === "in" ? "in" : "mm");
/** A typed length as the job takes it (a dot, no closing zeros), or null when it is none its field allows. */
const sent = (key: keyof typeof HTML_LENGTHS, text: string) => {
  const length = lengthOf(text, HTML_LENGTHS[key]);
  return length === null ? null : lengthText(length, HTML_LENGTHS[key].decimals);
};
const marginOk = (o: HtmlOptions) => o.margin !== "custom" || sent(UNITS[unitOf(o)].key, o[UNITS[unitOf(o)].key]) !== null;
const widthOk = (o: HtmlOptions) => o.width !== "custom" || sent("widthPx", o.widthPx) !== null;

/**
 * What was remembered, made good as this part arrives: a value no list has goes back to its default, and
 * a length shows in the canonical form (a dot) after a reload. Only what changes is returned.
 */
export function tidy(stored: HtmlOptions): HtmlOptions {
  const patch: HtmlOptions = {};
  for (const [key, value] of Object.entries(stored)) {
    const length = LENGTHS.includes(key as never) ? sent(key as keyof typeof HTML_LENGTHS, value) : null;
    const good = length ?? (key in HTML_PAGE_OPTIONS && listed(key as keyof HtmlPageOptions, value) ? value : (HTML_PAGE_DEFAULTS as HtmlOptions)[key]);
    if (good !== undefined && good !== value) patch[key] = good;
  }
  return patch;
}

/** Why Convert waits: a length of the visitor's own that cannot be sent as it stands. Nothing is clamped or rounded for them. */
export function problem(opts: HtmlOptions): string | undefined {
  const o = whole(opts);
  return !marginOk(o) ? UNITS[unitOf(o)].needs : !widthOk(o) ? words.widthNeeds : undefined;
}

/** The fields shown for this source: a file or pasted code stops before the web address's own three. */
const shown = (address: boolean) => FIELDS.slice(0, address ? FIELDS.length : FOR_ALL);

/** How many of the fields shown for this source are not at their default: the count on More options. */
export function changed(opts: HtmlOptions, address: boolean): number {
  const o = whole(opts);
  return shown(address).filter((key) => o[key] !== HTML_PAGE_DEFAULTS[key]).length;
}

/** Reset options: the fields shown for this source at their defaults, and the lengths of the maker's own with their unit. What is not shown is left as it is. */
export function fresh(address: boolean): HtmlOptions {
  return Object.fromEntries([...shown(address), ...LENGTHS, "marginUnit"].map((key) => [key, (HTML_PAGE_DEFAULTS as HtmlOptions)[key]]));
}

const two = (n: number) => String(n).padStart(2, "0");
/** The visitor's own calendar day, as the address and date line prints it. */
const today = (now: Date) => `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;

/**
 * The job's `options` (spec §4.1 "Sent"): the six fields every source has; a length of the visitor's own
 * only beside the Custom that reads it, in its canonical form; and for a web address its own four names,
 * `day` only with the address and date line on. A value no list has is sent as its default: the main
 * button already waits on a length that is not valid (`problem`).
 */
export function jobOptions(opts: HtmlOptions, address: boolean, now = new Date()): HtmlOptions {
  const o = whole(opts);
  const pick = (key: keyof HtmlPageOptions) => (listed(key, o[key]) ? o[key] : HTML_PAGE_DEFAULTS[key]);
  const length = (key: keyof typeof HTML_LENGTHS) => sent(key, o[key]) ?? HTML_PAGE_DEFAULTS[key];
  const out: HtmlOptions = Object.fromEntries(shown(address).map((key) => [key, pick(key)]));
  if (out.margin === "custom") {
    const unit = UNITS[unitOf(o)];
    out.marginUnit = unitOf(o);
    out[unit.key] = length(unit.key);
  }
  if (out.width === "custom") out.widthPx = length("widthPx");
  if (out.stamp === "on") out.day = today(now);
  return out;
}

/** The margin in the other unit, rounded to that unit's step, so the margin on the page does not jump (25 mm is 0.98 in; 1 in is 25.4 mm). A length that is not valid is left for the visitor to mend. */
export function inUnit(opts: HtmlOptions, unit: Unit): HtmlOptions {
  const o = whole(opts);
  const from = UNITS[unitOf(o)].key;
  const to = UNITS[unit].key;
  const length = lengthOf(o[from], HTML_LENGTHS[from]);
  if (from === to || length === null) return { marginUnit: unit };
  return { marginUnit: unit, [to]: lengthText(unit === "in" ? length / MM_PER_IN : length * MM_PER_IN, HTML_LENGTHS[to].decimals) };
}

type Fields = { id: string; opts: HtmlOptions; set: (patch: HtmlOptions) => void; say: (words: string) => void };

const select = ({ id, opts, set }: Fields, compact: boolean, key: Chosen): ReactNode => (
  <Select id={`${id}-${key}`} label={LABELS[key]} hideLabel={compact} value={whole(opts)[key]} options={choices(key)} onChange={(value) => set({ [key]: value })} />
);

/**
 * The margin's slot: its select, and beside it the length of a margin of the maker's own, with its unit
 * behind More options. The row has no room for the unit beside the number: it is in the field's name and the
 * slot's tooltip. There the length's field is the narrower one, so the select beside it shows "Custom" whole.
 */
function margin(f: Fields, compact: boolean) {
  const o = whole(f.opts);
  const custom = o.margin === "custom";
  const unit = UNITS[unitOf(o)];
  const valid = marginOk(o);
  return (
    <MmSlot id={f.id} compact={compact} on={custom} valid={valid} range={unit.range} title={unit.field} inline>
      <div className="min-w-0 flex-1">{select(f, compact, "margin")}</div>
      {custom && <MmField id={`${f.id}-${unit.key}`} label={unit.field} compact value={o[unit.key]} valid={valid} maxLength={LENGTH_CHARS} decimals={HTML_LENGTHS[unit.key].decimals} describedBy={`${f.id}-range`} onChange={(text) => f.set({ [unit.key]: text })} onRefused={() => f.say(unit.range)} className={compact ? "w-13 shrink-0" : "w-14 shrink-0"} />}
      {custom && !compact && (
        <SegmentedControl
          look="tabs"
          label={words.marginUnit}
          value={unitOf(o)}
          options={(Object.keys(UNITS) as Unit[]).map((value) => ({ value, label: UNITS[value].name, node: <abbr title={UNITS[value].name} aria-label={UNITS[value].name} className="no-underline">{value}</abbr> }))}
          onChange={(next) => f.set(inUnit(f.opts, next))}
          className="shrink-0"
        />
      )}
    </MmSlot>
  );
}

/** The row's third field from 1280 px: the margin, with the length of a margin of the maker's own. */
export function RowMargin(f: Fields) {
  return margin(f, true);
}

let languages: ReturnType<typeof languageChoices<string>> | undefined;

/**
 * The body behind More options (the phone's sheet, the tablet's dialog, the desktop's popover), in the order of
 * spec §4.6, which is the Tab order too. For a web address it ends with the address's own three fields
 * and the line that says where pages load from; a file or pasted code stops at Screen width. The range
 * lines sit at the end of their label's line, so choosing Custom changes no height.
 */
export function Panel({ address, ...f }: Fields & { address: boolean }) {
  const o = whole(f.opts);
  const ownWidth = o.width === "custom";
  const wide = widthOk(o);
  const id = `${f.id}-width`;
  const width = (
    <MmSlot id={id} compact={false} on={ownWidth} valid={wide} range={words.widthRange} title={words.widthPx} inline>
      <div className="min-w-0 flex-1">{select(f, false, "width")}</div>
      {ownWidth && <MmField id={`${id}-widthPx`} label={words.widthPx} compact value={o.widthPx} valid={wide} maxLength={LENGTH_CHARS} decimals={0} describedBy={`${id}-range`} onChange={(widthPx) => f.set({ widthPx })} onRefused={() => f.say(words.widthRange)} className="w-14 shrink-0" />}
    </MmSlot>
  );
  return (
    <OptionFields columns>
      <OptionColumn>
        <PageSetup pair size={select(f, false, "size")} orientation={select(f, false, "orientation")} margin={margin(f, false)} />
      </OptionColumn>
      <OptionColumn>
        <OptionPair>
          {select(f, false, "styles")}
          {select(f, false, "pages")}
        </OptionPair>
        {address ? (
          <OptionPair lead>
            {width}
            <Select id={`${f.id}-lang`} label={words.lang} value={o.lang} options={(languages ??= languageChoices<string>(HTML_LANGUAGES))} onChange={(lang) => f.set({ lang })} />
          </OptionPair>
        ) : (
          width
        )}
      </OptionColumn>
      {address && (
        <OptionColumn full>
          {/* The line takes what the second chip leaves of its row in the sheet, and the rest of the chips' row in the popover. */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <ToggleChip label={words.notices} title={words.noticesHelp} pressed={o.notices === "skip"} onChange={(on) => f.set({ notices: on ? "skip" : "show" })} data-testid={`${f.id}-notices`} />
            <ToggleChip label={words.stamp} title={words.stampHelp} pressed={o.stamp === "on"} onChange={(on) => f.set({ stamp: on ? "on" : "off" })} data-testid={`${f.id}-stamp`} />
            <p className="min-w-40 flex-1 text-[13px] leading-4.5 text-muted" data-testid={`${f.id}-country`}>
              {pagesLoadFrom}
            </p>
          </div>
        </OptionColumn>
      )}
    </OptionFields>
  );
}
