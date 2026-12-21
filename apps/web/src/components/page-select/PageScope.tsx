"use client";
import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { cx } from "../ui/cx";
import { SegmentedControl } from "../ui/SegmentedControl";
import { selectCopy } from "./copy";
import { RangeField, type RangeFieldHandle } from "./RangeField";
import { SCOPE_TABS, SCOPES, type Scope } from "./scopes";
import type { usePageSelection } from "./usePageSelection";

const PICKS = SCOPES.slice(1);

/**
 * The one way to say which pages (spec U2): Odd, Even or Custom with the typed list beside it, and the same
 * pages picked by clicking them (`usePageSelection`). Two places, one control:
 * - in the top row where the pages are the job (Extract, Delete): nothing picked cannot run, so there is no All;
 * - under "Pages" in More options (`all`) where the pages narrow the job: All comes first, and nothing
 *   picked means every page.
 */
export const PageScope = forwardRef<
  RangeFieldHandle,
  {
    s: ReturnType<typeof usePageSelection>;
    all?: boolean;
    /** Names the choice and the field: "Pages to keep", "Pages". */
    label: string;
    /** The typed list's example, when the tool has its own. */
    placeholder?: string;
    /** See RangeField `notice`. */
    notice?: string | null;
    onEnter?: () => void;
  }
>(function PageScope({ s, all, label, placeholder = "1-3, 5, 8-last", notice, onEnter }, ref) {
  // Custom was chosen with nothing picked yet: the choice shows for as long as focus stays in the control.
  const [typing, setTyping] = useState(false);
  const field = useRef<RangeFieldHandle>(null);
  // A click on Custom goes on to the list; the arrow keys stay among the choices (Tab reaches the list).
  const byPointer = useRef(false);
  useImperativeHandle(ref, () => ({ focus: () => field.current?.focus(), shake: () => field.current?.shake() }));
  const none = !s.narrowed;
  const value: Scope = all && none && !typing ? "all" : s.state.pick;
  return (
    // Below 400 px the field gets its own row under the choices, so it stays usable (F4/F5 UI P-5).
    // Under "Pages" the field's message is a line under it at every width (`data-fb-under`): a bubble would cover the choices.
    <div
      className={cx("flex min-w-0 gap-3", all ? "flex-col" : "items-center max-sm:flex-1 max-[399px]:flex-wrap")}
      data-testid="page-scope"
      data-fb-under={all ? "wrap" : undefined}
      onPointerDownCapture={() => (byPointer.current = true)}
      onKeyDownCapture={() => (byPointer.current = false)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setTyping(false);
      }}
    >
      <SegmentedControl
        look="tabs"
        label={label}
        value={value}
        options={all ? SCOPES : PICKS}
        onChange={(v) => {
          if (v === "all") s.clear();
          else if (v === "custom") s.custom();
          else s.quickPick(v);
          // Beside All, Custom with nothing picked changes nothing by itself: the list is what it asks for.
          setTyping(v === "custom");
          if (all && v === "custom" && byPointer.current) field.current?.focus();
        }}
        // In the top row below 1280 px the tabs sit closer, so the list beside them keeps its width.
        className={all ? undefined : SCOPE_TABS}
      />
      <RangeField
        ref={field}
        label={label}
        value={s.state.text}
        placeholder={value === "all" ? SCOPES[0].long : placeholder}
        differs={s.state.differs}
        error={s.errorText}
        notice={notice}
        clearLabel={selectCopy.clearSelection}
        canClear={!none}
        onChange={s.type}
        onBlur={s.blur}
        onClear={s.clear}
        onEnter={onEnter}
        className={all ? "min-w-0" : "min-w-0 flex-1 dock-bar:lg:max-xl:max-w-[190px] dock-bar:xl:flex-none dock-bar:xl:max-[1440px]:w-[220px] dock-bar:min-[1440px]:w-[300px] max-[399px]:basis-full"}
      />
    </div>
  );
});
