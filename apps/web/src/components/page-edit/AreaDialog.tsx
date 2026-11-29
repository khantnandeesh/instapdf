"use client";
import type { ReactNode } from "react";
import type { Area } from "@/lib/pdf/area";
import { AreaSelect } from "./AreaSelect";
import { PageDialog, pageDialogCopy, type PageDialogProps } from "./PageDialog";

export const areaDialogCopy = pageDialogCopy;

/**
 * A dialog with one page and a box to drag on it (Split by text, Crop). The box applies at once;
 * `status` is the line under the page that says what the box does on the page shown, and `action`
 * an extra button beside Done. The arrows step through the file's pages. `area` may differ from
 * page to page (Crop's box for each page); `controls` is a row of the tool's own under the status line.
 */
export function AreaDialog({
  area,
  onChange,
  areaLabel,
  ...rest
}: PageDialogProps & { area: Area | ((index: number) => Area); onChange: (area: Area, index: number) => void; areaLabel: string; controls?: (index: number) => ReactNode; reserve?: number | { whole: number; large: number } }) {
  return (
    <PageDialog
      {...rest}
      frame={(page, index) => (
        <AreaSelect value={typeof area === "function" ? area(index) : area} onChange={(next) => onChange(next, index)} label={areaLabel} className="ip-area--page">
          {page}
        </AreaSelect>
      )}
    />
  );
}
