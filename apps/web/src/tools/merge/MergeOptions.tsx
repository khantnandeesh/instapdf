"use client";
import { Group } from "@/components/page-select/OptionGroup";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import type { BookmarkMode, FormMode, MergeOptions as Options, TocMode } from "@/lib/pdf/merge-options";

const tocDescriptions: Record<TocMode, string> = {
  none: "No contents page.",
  names: "Adds a clickable list of files at the front.",
  titles: "Like file names, but uses each PDF's title when it has one.",
};
const bookmarkOptions: { value: BookmarkMode; label: string; description: string }[] = [
  { value: "keep", label: "Keep all", description: "Keeps each file's bookmarks as they are." },
  { value: "remove", label: "Remove all", description: "The merged file has no bookmarks." },
  { value: "perFile", label: "One per file", description: "Adds one bookmark per file, named after it." },
  { value: "perFileNested", label: "One per file, keep existing inside", description: "One bookmark per file, with that file's bookmarks inside it." },
];
const formOptions: { value: FormMode; label: string; description: string }[] = [
  { value: "rename", label: "Merge, rename duplicates", description: "Keeps every field. Repeated names get a number." },
  { value: "merge", label: "Merge", description: "Fields with the same name share one value." },
  { value: "flatten", label: "Flatten", description: "Turns fields into plain page content." },
  { value: "remove", label: "Remove", description: "Removes all form fields." },
];

/** ChoiceTile icon (30px, duotone): a page with no list, a list of names, or a list of titles. */
function TocIcon({ kind }: { kind: TocMode }) {
  return (
    <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true" className="max-lg:hidden" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect x="6.5" y="3.5" width="17" height="23" rx="2" fill="currentColor" fillOpacity={0.15} />
      {kind === "names" && <path d="M10.5 10h9M10.5 15h9M10.5 20h6" />}
      {kind === "titles" && <path d="M10.5 9.5h9M10.5 14h6M10.5 18h9M10.5 22h6" strokeWidth="1.5" />}
    </svg>
  );
}

/** A switch whose explanation is its tooltip and screen-reader description (owner override: minimal text). */
function SwitchRow({ id, label, description, checked, onChange }: { id: string; label: string; description: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div title={description}>
      <Switch id={id} label={label} checked={checked} onChange={onChange} describedBy={`${id}-desc`} className="w-full justify-between text-[15px]" />
      <p id={`${id}-desc`} className="sr-only">
        {description}
      </p>
    </div>
  );
}

/**
 * Contents page in Merge's top row from 1280 px (F25 §3.4): "Contents page" None · Names · Titles. Below
 * 1280 it folds back into More options (MergeOptions with `tocInRow`).
 */
export function MergeTocRow({ value, onChange }: { value: Options; onChange: (next: Options) => void }) {
  return (
    <div className="flex items-center gap-2.5" title={tocDescriptions[value.toc]} data-testid="merge-toc-row">
      <span aria-hidden="true" className="text-sm font-semibold whitespace-nowrap text-ink">
        Contents page
      </span>
      <SegmentedControl<TocMode>
        label="Contents page"
        look="tabs"
        value={value.toc}
        onChange={(v) => onChange({ ...value, toc: v })}
        options={[
          { value: "none", label: "None" },
          { value: "names", label: "Names" },
          { value: "titles", label: "Titles" },
        ]}
      />
    </div>
  );
}

/**
 * Merge's options (spec F3 M-5), behind the shared More options (spec U3): its groups under the shared
 * group heading (page-select/OptionGroup). `tocInRow`: the contents page choice is in the top row from 1280 px, so it is left out
 * here at that width.
 */
export function MergeOptions({ value, onChange, tocInRow }: { value: Options; onChange: (next: Options) => void; tocInRow?: boolean }) {
  const set = <K extends keyof Options>(key: K, v: Options[K]) => onChange({ ...value, [key]: v });
  return (
    <div className="flex flex-col gap-5" data-testid="merge-options">
      <Group title="Contents page">
        <div title={tocDescriptions[value.toc]} className={tocInRow ? "xl:hidden" : undefined}>
          <SegmentedControl<TocMode>
            label="Contents page"
            look="tiles"
            fullWidth
            value={value.toc}
            onChange={(v) => set("toc", v)}
            options={[
              { value: "none", label: "None", icon: <TocIcon kind="none" /> },
              { value: "names", label: "File names", shortLabel: "Names", icon: <TocIcon kind="names" /> },
              { value: "titles", label: "Document titles", shortLabel: "Titles", icon: <TocIcon kind="titles" /> },
            ]}
          />
          <p className="sr-only">
            {tocDescriptions[value.toc]}
          </p>
        </div>
        <SwitchRow
          id="merge-cover"
          label="First file is a cover"
          checked={value.cover}
          onChange={(v) => set("cover", v)}
          description={value.toc === "none" ? "Only used with a contents page." : "Puts the contents page after the first file and leaves the cover out of the list."}
        />
      </Group>
      <Select<BookmarkMode>
        id="merge-bookmarks"
        label="Bookmarks"
        value={value.bookmarks}
        options={bookmarkOptions}
        description={bookmarkOptions.find((o) => o.value === value.bookmarks)!.description}
        onChange={(v) => set("bookmarks", v)}
      />
      <Group title="Page layout">
        <SwitchRow id="merge-footer" label="Add file name to the footer" checked={value.footer} onChange={(v) => set("footer", v)} description="Writes the file's name small at the bottom of each of its pages." />
        <SwitchRow id="merge-same-width" label="Make all pages the same width" checked={value.sameWidth} onChange={(v) => set("sameWidth", v)} description="Scales pages to the width of the first page. Nothing is cropped." />
        <SwitchRow
          id="merge-double-sided"
          label="Pad for double-sided printing"
          checked={value.doubleSided}
          onChange={(v) => set("doubleSided", v)}
          description="Adds a blank page after each file with an odd page count, so every file starts on a front side."
        />
      </Group>
      <Select<FormMode>
        id="merge-forms"
        label="Form fields"
        value={value.forms}
        options={formOptions}
        description={formOptions.find((o) => o.value === value.forms)!.description}
        onChange={(v) => set("forms", v)}
      />
    </div>
  );
}
