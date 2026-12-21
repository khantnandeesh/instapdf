"use client";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { Button } from "../ui/Button";
import { SlidersIcon } from "../ui/icons";
import type { MoreOptionsContent } from "./MoreOptionsDialog";

// The dialog and the parts list are not in the first load (spec F4/F5 UI P-12): a lazy chunk,
// fetched when the trigger is hovered or focused.
const loadDialog = () => import("./MoreOptionsDialog");
const MoreOptionsDialog = dynamic(
  () => loadDialog().then((m) => m.MoreOptionsDialog),
  { ssr: false },
);
const prefetch = () => void loadDialog().catch(() => {});
// The trigger's own words, here and not in copy.ts: a tool with no page field (Merge, JPG to PDF) loads only these.
const MORE = "More options";

/**
 * The More options trigger and its dialog (spec F4/F5 UI P-4, P-5; U3): the one build of More options,
 * in every tool that has any. The trigger reads "More options"; a count bubble on its corner says how
 * many options changed (the words are in its accessible name); in the row below 1280 px (F25 §3.4) and
 * in the bar it is a 44px icon button with a tooltip, and on phones a bare 44px icon beside the primary.
 */
export function MoreOptions({
  changed,
  disabled,
  pending,
  onReset,
  content,
}: {
  changed: number;
  disabled?: boolean;
  /** The options are a lazy part still on its way (HTML to PDF): a press is kept, the trigger shows the shared busy look, and the dialog opens when they are here. */
  pending?: boolean;
  /** Puts every option here back to its default: "Reset options" in the dialog's footer, off while `changed` is 0. */
  onReset: () => void;
  content: MoreOptionsContent;
}) {
  const [asked, setOpen] = useState(false);
  // A run that starts takes the dialog away, and a press kept for a part still on its way is dropped with it:
  // nothing opens over the progress or the result.
  if (asked && disabled) setOpen(false);
  const open = asked && !pending && !disabled;
  const trigger = useRef<HTMLButtonElement>(null);
  const name = changed
    ? `${MORE}, ${changed} changed`
    : MORE;
  return (
    // `relative`: from 1024 px the popover hangs under the button, right-aligned to it (F25 §3.3).
    <span className="relative inline-flex">
      <Button
        ref={trigger}
        variant="soft"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={name}
        busy={asked && pending}
        disabled={disabled}
        data-testid="more-options"
        onPointerEnter={prefetch}
        onFocus={prefetch}
        onClick={() => setOpen((o) => !o)}
        className="ip-more-trigger group/more relative h-11 dock-bar:max-xl:size-11 dock-bar:max-xl:px-0 max-sm:size-11! max-sm:px-0"
        iconStart={<SlidersIcon size={18} />}
      >
        <span aria-hidden="true" className="ip-more-label dock-bar:max-xl:hidden">
          {MORE}
        </span>
        {/* One count bubble on the corner at every width: it never changes the button's width, so the row
            and the popover under it stay still when an option is toggled (no layout shift). The number is
            drawn by CSS, not text: the button's visible words stay "More options", which its name starts with. */}
        {changed > 0 && (
          <span
            aria-hidden="true"
            data-testid="more-options-count"
            data-count={changed}
            className="ip-more-count mp-tick-in"
          />
        )}
        <span
          aria-hidden="true"
          className="ip-tooltip ip-more-tip dock-bar:max-xl:group-hover/more:block dock-bar:max-xl:group-focus-visible/more:block"
        >
          {MORE}
        </span>
      </Button>
      <MoreOptionsDialog
        open={open}
        onClose={() => setOpen(false)}
        returnFocusRef={trigger}
        content={content}
        reset={changed > 0 ? onReset : undefined}
      />
    </span>
  );
}
