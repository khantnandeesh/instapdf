"use client";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import { keepEarlyFiles, markIntakeReady, takeEarlyFiles } from "@/lib/perf/early-intake";
import { prefetchPdfjs } from "@/lib/pdf/pdfjs";
import { Button, type ButtonSize, type ButtonVariant } from "../ui/Button";
import { pickedFromDevice } from "../cloud/tool-cloud";
import { markQuietFocus } from "../ui/focus";
import { cx } from "../ui/cx";
import { copy } from "./copy";

export type FilePickerHandle = { open: () => void; focus: () => void; element: HTMLButtonElement | null };

/**
 * Visible button that opens a visually hidden file input. The input stays in
 * the DOM (tests use setInputFiles) and is reset after each pick so the same
 * file can be picked twice. Hover/focus prefetches pdf.js.
 * Works before the page's code arrives (EarlyIntakeScript): a pick or drop made then is handed to
 * `onFiles` as soon as this mounts, and the button shows its busy look meanwhile (Button `wake`).
 */
export const FilePicker = forwardRef<
  FilePickerHandle,
  {
    accept: string;
    multiple: boolean;
    onFiles: (files: File[], trigger: HTMLElement | null) => void;
    label: string;
    variant?: ButtonVariant;
    size?: ButtonSize;
    icon?: ReactNode;
    sources?: ReactNode;
    disabled?: boolean;
    className?: string;
    /** Classes for the wrapper (with a cloud caret, the span that draws the split button's shared glow). */
    wrapperClassName?: string;
    /** Classes for the label (for example `max-[399px]:sr-only` for an icon-only button on narrow screens). */
    labelClassName?: string;
    inputTestId?: string;
  }
>(function FilePicker({ accept, multiple, onFiles, label, variant = "primary", size = "lg", icon, sources, disabled, className, wrapperClassName, labelClassName, inputTestId }, ref) {
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // The busy look for an early pick lives in the server HTML only: once mounted the tool shows its own state,
  // and the button's text is its label alone again.
  const [mounted, setMounted] = useState(false);
  // Mount: the page's code handles picks now; files chosen or dropped before it ran are taken here
  // (the first picker to mount takes them), after every mount effect of the tool has run.
  useEffect(() => {
    markIntakeReady();
    setMounted(true);
    const early = disabled ? null : takeEarlyFiles();
    if (!early) return;
    let done = false;
    const t = window.setTimeout(() => {
      done = true;
      onFiles(early, button.current);
    }, 0);
    // Unmounted first (Strict Mode's second mount, a quick route change): the next picker takes them.
    return () => {
      window.clearTimeout(t);
      if (!done) keepEarlyFiles(early);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);
  useImperativeHandle(ref, () => ({
    open: () => input.current?.click(),
    focus: () => button.current?.focus(),
    get element() {
      return button.current;
    },
  }));
  return (
    // With a `sources` slot (F23 caret) the two halves form one split button (components/cloud/cloud.css).
    <span data-ip-picker="" className={cx(process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" && sources ? `ip-split inline-flex ${variant === "tool" ? "ip-split--tool" : "ip-split--lg"}` : "inline-flex", wrapperClassName)}>
      <Button
        ref={button}
        data-ip-pick=""
        wake={mounted ? undefined : copy.statusLoading}
        variant={variant}
        size={size}
        iconStart={icon}
        disabled={disabled}
        className={className}
        onPointerEnter={prefetchPdfjs}
        onFocus={prefetchPdfjs}
        onClick={(e) => {
          // A mouse or touch click (detail > 0; Enter and Space give 0) keeps the button ring-free
          // when the window comes back from the file dialog (eval G-7).
          if (e.detail > 0) markQuietFocus(e.currentTarget);
          input.current?.click();
        }}
      >
        {labelClassName ? <span className={labelClassName}>{label}</span> : label}
      </Button>
      {sources}
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        data-testid={inputTestId}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) {
            // F23: a pick here (a tool's own picker) makes "This device" the last used source (U-12).
            if (process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" && sources) pickedFromDevice();
            onFiles(files, button.current);
          }
        }}
      />
    </span>
  );
});
