export type Scope = "all" | "odd" | "even" | "custom";

/**
 * The page scopes in their one order, with their one wording (our own; spec U2): the short name in a
 * choice, the full one where it stands alone. `PageScope` shows them with the typed list; Rotate's
 * "Apply to" shows the first three under their full names.
 */
export const SCOPES: { value: Scope; label: string; long: string }[] = [
  { value: "all", label: "All", long: "All pages" },
  { value: "odd", label: "Odd", long: "Odd pages" },
  { value: "even", label: "Even", long: "Even pages" },
  { value: "custom", label: "Custom", long: "Custom" },
];

/**
 * The scopes' track in a top row: it keeps its width, so its tabs are tighter where the row is full (below
 * 1440 px, and more so below 1280). The room left over is for text that runs a little wider on another
 * machine, or in the fallback font before ours has loaded: the track cannot shrink to make it.
 */
export const SCOPE_TABS = "shrink-0 max-[1440px]:[&_.mp-tab]:px-3 max-xl:[&_.mp-tab]:px-2.5";
