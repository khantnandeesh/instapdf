"use client";
import { formatBytes } from "@/lib/pdf/naming";
import { IconButton } from "../ui/IconButton";
import { CloseIcon, LockIcon } from "../ui/icons";
import { Spinner } from "../ui/Spinner";
import { copy } from "./copy";
import { TileBadge, TilePage, TileRemove } from "../tile/parts";
import { sourceFiles } from "./source-file";
import { PageThumb } from "./Thumbnail";
import type { LoadedFile } from "./types";

/** Files view: one card per file. (F3 adds drag reordering through `reorderable`.) */
export function FileGrid({ files, onRemove }: { files: LoadedFile[]; onRemove: (file: LoadedFile) => void; reorderable?: boolean }) {
  return (
    <div role="list" aria-label="Files" className="ip-tile-grid" data-testid="file-grid">
      {files.map((f) => (
        <FileCard key={f.id} file={f} onRemove={() => onRemove(f)} />
      ))}
    </div>
  );
}

/** The sheet a file with no page picture shows (a document that is not opened here): A4, in portrait. */
const SHEET = { width: 595, height: 842 };

export function FileCard({ file, onRemove }: { file: LoadedFile; onRemove: () => void }) {
  const plain = file.kind === "document";
  // A file a source other than the picker made (a web address) says how it is shown: its words in the size's place, its badge, and what it stands for as the tile's name.
  const own = sourceFiles.get(file.source);
  const meta =
    file.status === "loading"
      ? "Reading…"
      : file.status === "locked"
        ? "Password needed"
        : plain
          ? (own?.meta ?? formatBytes(file.size))
          : `${file.damaged ? copy.damaged : copy.pages(file.pageCount)} · ${formatBytes(file.size)}`;
  return (
    <div role="listitem" aria-label={own?.title} className="group/tile ip-tile flex min-w-0 flex-col gap-1" data-testid="file-card">
      <div className="ip-tile__box relative grid place-items-center">
        {file.status === "ready" && plain ? (
          // No page to draw: a blank sheet that names the format, where a PDF shows its first page.
          <TilePage size={SHEET} data-testid="file-sheet">
            <TileBadge muted>{own?.badge ?? file.name.split(".").pop()!.toUpperCase()}</TileBadge>
          </TilePage>
        ) : file.status === "ready" && file.pages ? (
          <TilePage size={file.pages[0]}>
            <PageThumb fileId={file.id} index={0} />
          </TilePage>
        ) : file.status === "loading" ? (
          <Spinner still size={24} label={`Reading ${file.name}`} className="text-brand-strong" />
        ) : (
          <LockIcon size={28} className="text-muted" />
        )}
        <TileRemove label={`Remove ${file.name}`} className="max-lg:hidden" onClick={onRemove} />
      </div>
      {/* Below 1024 px the remove button sits beside the name, never on the page (PT-1 rule 6). */}
      <span className="mt-0.5 flex min-w-0 items-center gap-1">
        <span className="min-w-0 flex-1 truncate text-sm font-bold text-ink" title={own?.title ?? file.name}>
          {file.name}
        </span>
        <IconButton label={`Remove ${file.name}`} variant="soft" className="size-11 shrink-0 lg:hidden" icon={<CloseIcon size={18} />} onClick={onRemove} />
      </span>
      <span className="text-sm text-muted tabular-nums" data-testid="file-meta">
        {meta}
      </span>
    </div>
  );
}
