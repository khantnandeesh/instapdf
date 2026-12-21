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

/** The scopes' track in a top row: it keeps its width, and its tabs are tighter below 1280 px, where the row is full. */
export const SCOPE_TABS = "shrink-0 max-xl:[&_.mp-tab]:px-3";
