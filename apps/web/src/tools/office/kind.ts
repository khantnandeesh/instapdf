import type { ReadyFile, ToolOutput } from "@/components/tool-flow/types";
import type { SegmentOption } from "@/components/ui/SegmentedControl";
import type { FlowTool } from "@/tools/registry";

/** One choice in a tool's options row: the group's name, its options and the one a first visit starts on. */
export type OfficeChoice<V extends string = string> = { label: string; options: SegmentOption<V>[]; initial: V };

/**
 * What one PDF to Office tool adds to the shared page: its tool, its choices and its converter.
 * `O` is the tool's options, one value per choice: none for PowerPoint, Word's layout, Excel's few.
 */
export type OfficeKind<O extends Record<string, string>> = {
  tool: FlowTool;
  /** The choices of the options row, in the order they are shown. Each is remembered for the next visit. */
  choices: { [K in keyof O]: OfficeChoice<O[K]> };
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
