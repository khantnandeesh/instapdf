"use client";
import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { cx } from "../ui/cx";
import { SegmentedControl } from "../ui/SegmentedControl";
import { selectCopy } from "./copy";
import { RangeField, type RangeFieldHandle } from "./RangeField";
import { SCOPES, type Scope } from "./scopes";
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
    /** The typed list's example ("1-3, 5, 8-last"), where there is no All. */
    placeholder?: string;
    /** See RangeField `notice`. */
    notice?: string | null;
    onEnter?: () => void;
  }
>(function PageScope({ s, all, label, placeholder, notice, onEnter }, ref) {
  // Custom was chosen with nothing picked yet: the choice shows while the list is being typed.
  const [typing, setTyping] = useState(false);
  const field = useRef<RangeFieldHandle>(null);
  useImperativeHandle(ref, () => ({ focus: () => field.current?.focus(), shake: () => field.current?.shake() }));
  const none = s.count === 0 && !s.state.text;
  const value: Scope = all && none && !typing ? "all" : s.state.pick;
  return (
    // Below 400 px the field gets its own row under the choices, so it stays usable (F4/F5 UI P-5).
    <div className={cx("flex min-w-0 gap-3", all ? "flex-col" : "items-center max-sm:flex-1 max-[399px]:flex-wrap")} data-testid="page-scope">
      <SegmentedControl
        look={all ? "tabs" : "tiles"}
        label={label}
        value={value}
        options={all ? SCOPES : PICKS}
        onChange={(v) => {
          if (v === "all") s.clear();
          else if (v === "custom") s.custom();
          else s.quickPick(v);
          // Beside All, Custom with nothing picked changes nothing by itself: the list is what it asks for.
          if (all && v === "custom") {
            setTyping(true);
            field.current?.focus();
          }
        }}
        fullWidth
        className={all ? undefined : "shrink-0 dock-bar:w-auto dock-bar:gap-2.5 max-sm:dock-bar:[&>button]:px-2"}
      />
      <RangeField
        ref={field}
        label={label}
        value={s.state.text}
        placeholder={(all ? SCOPES[0].long : placeholder) ?? ""}
        differs={s.state.differs}
        error={s.errorText}
        notice={notice}
        clearLabel={selectCopy.clearSelection}
        canClear={!none}
        onChange={s.type}
        onBlur={() => {
          setTyping(false);
          s.blur();
        }}
        onClear={s.clear}
        onEnter={onEnter}
        className={all ? "min-w-0" : "min-w-0 flex-1 dock-bar:lg:max-xl:max-w-[190px] dock-bar:xl:flex-none dock-bar:xl:max-[1440px]:w-[220px] dock-bar:min-[1440px]:w-[300px] max-[399px]:basis-full"}
      />
    </div>
  );
});
