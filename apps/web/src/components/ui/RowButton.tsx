import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

/**
 * A row of a list that picks its item (the result's files): the whole row is the button, start-aligned,
 * at least 44px tall, with one 10px radius; the row on show is `current` (`aria-current`), tinted by its list.
 */
export function RowButton({ current, className, children, type = "button", ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-current"> & { current?: boolean; children: ReactNode }) {
  return (
    <button type={type} aria-current={current ? "true" : undefined} className={cx("min-h-11 min-w-0 flex-1 cursor-pointer rounded-[10px] py-0.5 ps-3 pe-2 text-start disabled:cursor-default", className)} {...rest}>
      {children}
    </button>
  );
}
