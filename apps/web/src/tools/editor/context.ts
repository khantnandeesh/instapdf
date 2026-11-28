"use client";
import { createContext, useContext } from "react";
import type { Controller } from "./controller";
import type { ToolId } from "./store";

export const EditorContext = createContext<Controller | null>(null);

export function useCtl(): Controller {
  const c = useContext(EditorContext);
  if (!c) throw new Error("EditorContext missing");
  return c;
}

/** CSS px per point at 100% zoom (96 / 72), as PDF viewers use. */
export const BASE_SCALE = 4 / 3;
export const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4;

/**
 * The editor serves two pages (spec F17): Edit PDF with every tool, and Fill & sign, the same
 * editor with only what filling a form and signing it needs. Form fields the file has are filled
 * in either.
 */
export type EditorMode = "edit" | "sign";
export const EDITOR_MODES: Record<EditorMode, { title: string; tools: readonly ToolId[] | null }> = {
  edit: { title: "Edit PDF", tools: null },
  sign: { title: "Fill & sign", tools: ["select", "text", "sign"] },
};
export const EditorModeContext = createContext<EditorMode>("edit");
const HAS: Record<EditorMode, (id: ToolId) => boolean> = {
  edit: () => true,
  sign: (id) => !!EDITOR_MODES.sign.tools?.includes(id),
};
export function useEditorMode() {
  const mode = useContext(EditorModeContext);
  return { mode, title: EDITOR_MODES[mode].title, has: HAS[mode] };
}
