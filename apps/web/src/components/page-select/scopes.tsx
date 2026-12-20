import type { ReactNode } from "react";
import { StripGlyph } from "./Step";

export type Scope = "all" | "odd" | "even" | "custom";

const glyph = (...filled: boolean[]) => <StripGlyph groups={[3]} filled={filled} />;
/**
 * The page scopes in their one order, with their one wording (our own) and glyph (spec U2): the short name in
 * a choice, the full one where it stands alone. `PageScope` shows them with
 * the typed list; Rotate's "Apply to" shows the first three under their full names.
 */
export const SCOPES: { value: Scope; label: string; long: string; icon: ReactNode }[] = [
  { value: "all", label: "All", long: "All pages", icon: glyph(true, true, true) },
  { value: "odd", label: "Odd", long: "Odd pages", icon: glyph(true, false, true) },
  { value: "even", label: "Even", long: "Even pages", icon: glyph(false, true, false) },
  { value: "custom", label: "Custom", long: "Custom", icon: glyph(false, true, true) },
];
