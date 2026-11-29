"use client";
import { useRemembered } from "@/components/page-select/hooks";
import { MoreOptions } from "@/components/page-select/MoreOptions";
import { runInWorker } from "@/lib/pdf/worker-client";
import { flowTool } from "@/tools/registry";
import { PickPagesFlow } from "@/tools/to-image/PickPagesFlow";
import { Button } from "@/components/ui/Button";
import { ToggleChip } from "@/components/ui/ToggleChip";
import type { AnnotationKind } from "@/lib/pdf/annotations";
import { ANNOTATION_CHOICES, annotationsCopy as c } from "./copy";
import "./doc-tools.css";

const tool = flowTool("remove-pdf-annotations");

type Remembered = Record<AnnotationKind, boolean>;
// Links are how a reader moves around the file: they stay unless asked for.
const defaults = Object.fromEntries(ANNOTATION_CHOICES.map((k) => [k.id, k.id !== "link"])) as Remembered;
const check = (s: Record<string, unknown>): Partial<Remembered> => Object.fromEntries(ANNOTATION_CHOICES.filter((k) => typeof s[k.id] === "boolean").map((k) => [k.id, s[k.id] as boolean]));
const every = (on: boolean) => Object.fromEntries(ANNOTATION_CHOICES.map((k) => [k.id, on])) as Remembered;

/**
 * Remove annotations (spec F10 §1): takes highlights, notes, drawings, stamps and, when asked, links
 * off every page or the picked ones. Form fields are not annotations here: they stay.
 */
export function RemoveAnnotationsTool() {
  const [opts, setOpts, optsLive] = useRemembered(tool.slug, defaults, check);
  const changed = ANNOTATION_CHOICES.filter((k) => !!opts[k.id] !== defaults[k.id]).length;
  const on = ANNOTATION_CHOICES.filter((k) => opts[k.id]).length;
  // One chip a kind (AC-1233): strikethroughs can go while highlights stay. All and None set the lot.
  const kinds = (
    <div className="flex flex-col gap-3" data-testid="annot-kinds">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-ink">{c.step}</p>
        <span className="flex items-center gap-1">
          <Button variant="plain" size="sm" disabled={on === ANNOTATION_CHOICES.length} onClick={() => setOpts(every(true))}>{c.all}</Button>
          <Button variant="plain" size="sm" disabled={on === 0} onClick={() => setOpts(every(false))}>{c.none}</Button>
        </span>
      </div>
      <div role="group" aria-label={c.kinds} className="flex flex-wrap gap-2">
        {ANNOTATION_CHOICES.map((k) => (
          <ToggleChip key={k.id} label={k.label} pressed={!!opts[k.id]} onChange={(v) => setOpts({ [k.id]: v } as Partial<Remembered>)} data-testid={`annot-${k.id}`} />
        ))}
      </div>
      <p className="ip-doc-note">{c.note}</p>
    </div>
  );
  return (
    <PickPagesFlow
      tool={tool}
      verb="cleaned"
      gridHint={c.gridHint}
      primaryLabel={c.primary}
      canRun={() => (on ? true : c.needs)}
      run={async (sources, signal, onProgress) => {
        const out = await runInWorker(
          {
            kind: "annotations",
            zipName: tool.flow.outputName?.(sources.map((s) => s.name)) ?? "",
            kinds: ANNOTATION_CHOICES.filter((k) => optsLive.current[k.id]).map((k) => k.id),
            files: sources.map((s) => ({ name: s.name, source: s.source, password: s.password, pages: s.pages })),
          },
          { signal, onProgress },
        );
        return { name: out.name, type: out.type, blob: out.blob, size: out.blob.size, pageCount: out.pageCount, entries: out.entries, wasEncrypted: out.wasEncrypted, warnings: out.warnings };
      }}
      renderMore={(ctx) => <MoreOptions changed={changed} disabled={ctx.disabled} content={{ extra: kinds }} />}
    />
  );
}
