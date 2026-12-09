import type { ComponentType } from "react";
import type { ReadyFile, ToolOutput } from "@/components/tool-flow/types";
import type { SegmentOption } from "@/components/ui/SegmentedControl";
import { flowTool, type FlowTool } from "@/tools/registry";

/** One choice in a tool's options: the group's name, its options and the one a first visit starts on. */
export type OfficeChoice<V extends string = string> = {
  label: string;
  options: SegmentOption<V>[];
  initial: V;
  /** One press away, behind More options, as a list under the choice's name (the kind brings the control: `More`). */
  more?: true;
};

/** What the More options control of a tool is handed (OfficeMore.tsx): the choices kept there and their values. */
export type OfficeMoreProps = {
  choices: [key: string, choice: OfficeChoice][];
  value: Record<string, string>;
  onChange: (key: string, value: string) => void;
  disabled: boolean;
};

/**
 * What one PDF to Office tool adds to the shared page: its tool, its choices and its converter.
 * `O` is the tool's options, one value per choice: none for PowerPoint, Word's layout, Excel's three.
 */
export type OfficeKind<O extends Record<string, string>> = {
  tool: FlowTool;
  /** The choices, in the order they are shown. Each is remembered for the next visit. */
  choices: { [K in keyof O]: OfficeChoice<O[K]> };
  /**
   * The shared More options control (`OfficeMore`), named by a tool that keeps choices there (`more`).
   * A tool whose choices all fit the row leaves it out, and its page never loads the control.
   */
  More?: ComponentType<OfficeMoreProps>;
  /** The main button's words where they follow a choice (Excel: "Convert to CSV"). Absent, or nothing returned: the tool's action label. */
  action?: (options: O) => string | undefined;
  /** Fetches the converter while the person looks at their file, so the press does not wait for code. */
  warm: () => void;
  convert: (files: ReadyFile[], options: O, signal: AbortSignal, onProgress: (fraction: number) => void) => Promise<ToolOutput>;
  /** Whether a file is a scan (pictures of pages, no text to edit). Absent: the tool has nothing to say about scans. */
  scanned?: (file: ReadyFile) => Promise<boolean>;
};

type Choices = Record<string, OfficeChoice>;

/** The options of a first visit: each choice on its `initial`. */
export const firstOptions = <O extends Record<string, string>>(choices: OfficeKind<O>["choices"]): O =>
  Object.fromEntries(Object.entries(choices as Choices).map(([key, c]) => [key, c.initial])) as O;

/** What was remembered and is still on offer: a stored value that is not one of its choice's options is dropped. */
export const keptOptions = <O extends Record<string, string>>(choices: OfficeKind<O>["choices"], stored: Record<string, unknown>): Partial<O> =>
  Object.fromEntries(
    Object.entries(choices as Choices)
      .filter(([key, c]) => c.options.some((o) => o.value === stored[key]))
      .map(([key]) => [key, stored[key]]),
  ) as Partial<O>;

/**
 * Where each choice is shown: in the options row as tabs, or behind More options. Without the control
 * (`More`) every choice stays in the row, so none can be lost from the page.
 */
export function placedChoices<O extends Record<string, string>>({ choices, More }: Pick<OfficeKind<O>, "choices" | "More">) {
  const all = Object.entries(choices as Choices);
  return { row: all.filter(([, c]) => !More || !c.more), more: all.filter(([, c]) => !!More && !!c.more) };
}

/** The tools' one lazy part (run.ts): the converters' way in, the scan check, and the page's work on a file. */
export const officePart = () => import("./run");
type Run = Awaited<ReturnType<typeof officePart>>;
/** A converter's way in, as `lib/office` exports the three (run.ts). */
type Converter<O> = (sources: { name: string; source: Blob; password?: string }[], options: O, signal: AbortSignal, onProgress: (fraction: number) => void) => Promise<ToolOutput>;

/**
 * A tool's kind, from what is its own: its slug, its choices and which converter of the shared lazy part
 * (run.ts) it runs. What the three share is written here once: the part is fetched when a file is picked,
 * the converter is handed each file's name, bytes and password with the chosen options, and a scan is
 * found by the same check.
 */
export function officeKind<O extends Record<string, string>>(
  slug: string,
  choices: OfficeKind<O>["choices"],
  pick: (part: Run) => { convert: Converter<O>; warm: () => void },
  own: Pick<OfficeKind<O>, "More" | "action"> = {},
): OfficeKind<O> {
  return {
    tool: flowTool(slug),
    choices,
    warm: () => void officePart().then((part) => pick(part).warm(), () => {}),
    convert: async (files, options, signal, onProgress) =>
      pick(await officePart()).convert(
        files.map((f) => ({ name: f.name, source: f.source, password: f.password })),
        options,
        signal,
        onProgress,
      ),
    scanned: async (f) => (await officePart()).looksScanned(f.source, f.password),
    ...own,
  };
}
