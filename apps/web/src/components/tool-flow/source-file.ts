/**
 * How a file that a source other than the picker made is shown and treated (PasteSource: a web address;
 * docs/specs/f14-html-to-pdf.md §4.4). The source's dialog writes it down when it makes the file
 * (PasteDialog.tsx, from `PasteWords.tile`); the tile, the flow's intake and the toolbar read it. A file
 * is known by what made it, never by its name or its ending: a file a visitor picks or drops is not here.
 */
export type SourceTile = {
  /** In the size's place under the name ("Web address"): such a file has no size worth showing. */
  meta: string;
  /** On the sheet, in the format's place ("Web"). */
  badge: string;
  /** The tile's tooltip and accessible name: what the file stands for, in full (the address). */
  title?: string;
  /** The toolbar's replace button for it ("Change address"): it opens the source's dialog, never the file chooser. */
  change?: string;
  /** Nothing of it is uploaded: its job has no upload phase, so the pill never says "Uploading". */
  unsent?: boolean;
};

export const sourceFiles = new WeakMap<object, SourceTile>();
