"use client";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { LoadedFile } from "../tool-flow/types";
import { planFiles, useLazyModule, useLiveState } from "./hooks";
import type * as Sel from "./selection";

const loadSelection = () => import("./selection");
const EMPTY: Sel.SelectionState = { sets: {}, text: "", differs: false, anchor: null, pick: "custom" };
/** Until the model arrives: nothing is selected and nothing is wrong. */
const NO_FACTS: ReturnType<typeof Sel.facts<Sel.SelFile>> = { error: null, errorText: null, count: 0, narrowed: false, problem: null, empty: [], full: [] };

/**
 * The page selection of Extract (picked) and Delete (marked) as a hook (spec F4/F5 UI P-4
 * `usePageSelection`): click, Shift+click, Ctrl/Cmd+click, Space, Shift+Space, Escape, the field.
 * The selection model (./selection, with the range parser) arrives after hydration; until then
 * nothing can be selected, because no file is ready yet.
 */
export function usePageSelection(onUserChange?: (state: Sel.SelectionState, files: Sel.SelFile[], facts: typeof NO_FACTS) => void) {
  const sel = useLazyModule(loadSelection);
  const selRef = useRef(sel);
  selRef.current = sel;
  // Live state (eval G-3): the run reads the selection as typed, even before React shows it.
  const [files, setFiles, filesRef] = useLiveState<Sel.SelFile[]>([]);
  const [state, setState, live] = useLiveState<Sel.SelectionState>(EMPTY);

  const onFilesChange = useCallback((all: LoadedFile[]) => {
    const next = planFiles(all);
    setFiles((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [setFiles]);
  useEffect(() => {
    if (sel) setState((s) => sel.syncFiles(s, files));
  }, [files, sel, setState]);
  // The live message follows the user's own changes, not files arriving.
  const user = useRef(false);
  const onUserRef = useRef(onUserChange);
  onUserRef.current = onUserChange;
  useEffect(() => {
    if (!user.current) return;
    user.current = false;
    onUserRef.current?.(state, filesRef.current, selRef.current?.facts(state, filesRef.current) ?? NO_FACTS);
  }, [state, filesRef]);

  const actions = useMemo(() => {
    // A user's change: the live message follows it (blur and Start over say nothing).
    const change = (fn: (m: typeof Sel, s: Sel.SelectionState) => Sel.SelectionState) => {
      const m = selRef.current;
      if (!m) return;
      user.current = true;
      setState((s) => fn(m, s));
    };
    return {
      activate: (fileId: string, index: number, shift: boolean) =>
        change((m, s) => (shift ? m.extendTo(s, filesRef.current, fileId, index) : m.togglePage(s, filesRef.current, fileId, index))),
      type: (text: string) => change((m, s) => m.typeText(s, text, filesRef.current)),
      blur: () => setState((s) => selRef.current?.blurText(s, filesRef.current) ?? s),
      clear: () => change((m, s) => m.clearSelection(s)),
      selectAll: () => change((m, s) => m.selectAll(s, filesRef.current)),
      quickPick: (pick: "odd" | "even") => change((m, s) => m.quickPick(s, filesRef.current, pick)),
      /** Extract's Custom pick: the selection stays, the field is free to edit. */
      custom: () => setState((s) => (s.pick === "custom" ? s : { ...s, pick: "custom" })),
      reset: () => setState(EMPTY),
    };
  }, [filesRef, setState]);
  const total = files.reduce((n, f) => n + f.pageCount, 0);
  /**
   * The run and Enter: the selection and files as the last change left them (`live`), with the same
   * facts the dock shows (`facts` in ./selection: the count, the list's error, what stops the run).
   */
  const current = useCallback(() => ({ state: live.current, files: filesRef.current, ...(selRef.current?.facts(live.current, filesRef.current) ?? NO_FACTS) }), [filesRef, live]);
  return { files, state, ...(sel?.facts(state, files) ?? NO_FACTS), total, onFilesChange, current, ...actions };
}
