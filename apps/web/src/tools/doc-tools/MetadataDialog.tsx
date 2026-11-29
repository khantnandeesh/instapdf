"use client";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import "@/components/ui/dialog.css";
import { metadataCopy as c } from "./copy";

/** Metadata (spec F10 §3): the details form in the shared dialog, the same at every width. Changes apply at once. */
export function MetadataDialog({ open, onClose, many, children }: { open: boolean; onClose: () => void; /** Several files: all get the same details. */ many: boolean; children: ReactNode }) {
  return (
    <Dialog open={open} wide onClose={onClose} onCloseButton={onClose} title={c.dialogTitle} description={many ? c.many : c.dialogHelp} footer={<Button variant="primary" onClick={onClose}>{c.done}</Button>}>
      {children}
    </Dialog>
  );
}
