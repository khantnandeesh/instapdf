import type { ReactNode } from "react";

/**
 * A full-density tool's fields, laid out the two ways the shared flow shows them (F25 §3.4): `row` is
 * the compact line in the top row from 1280 px, each field one width; otherwise they stack, labelled,
 * behind Options. One layout for every tool with such fields (Image to PDF, HTML to PDF).
 */
export function OptionFields({ row, children }: { row?: boolean; children: ReactNode }) {
  return <div className={row ? "flex items-center gap-2 [&>div]:w-[164px]" : "flex flex-col gap-3.5"}>{children}</div>;
}
