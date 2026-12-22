"use client";
/**
 * Form tool options (U-F2): the kind of field to draw, then Detect and Tab order. Sits in the
 * top bar's tool-options slot on wide screens and in the context strip below 1024 px.
 */
import { memo, useId, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { IconRadios } from "@/components/ui/IconRadios";
import { CheckboxIcon, DetectIcon, DropdownIcon, ListIcon, MultilineIcon, RadioIcon, SignatureIcon, TabOrderIcon, TextFieldIcon } from "./icons";
import "./forms.css";

/** What the Form tool draws next. "multiline" is a text field with Multi-line on. */
export type DrawKind = "text" | "multiline" | "checkbox" | "radio" | "dropdown" | "list" | "signature";

export const DRAW_KINDS: { value: DrawKind; label: string; icon: ReactNode }[] = [
  { value: "text", label: "Text field", icon: <TextFieldIcon /> },
  { value: "multiline", label: "Multi-line text", icon: <MultilineIcon /> },
  { value: "checkbox", label: "Checkbox", icon: <CheckboxIcon /> },
  { value: "radio", label: "Radio buttons", icon: <RadioIcon /> },
  { value: "dropdown", label: "Dropdown", icon: <DropdownIcon /> },
  { value: "list", label: "List", icon: <ListIcon /> },
  { value: "signature", label: "Signature field", icon: <SignatureIcon /> },
];

export type FormToolOptionsProps = {
  kind: DrawKind;
  onKind: (kind: DrawKind) => void;
  /** Detect fields is running or its proposals are under review. */
  detecting?: boolean;
  onDetect: () => void;
  tabOrderOpen?: boolean;
  onTabOrder: () => void;
};

const DETECT_HELP = "Find the blanks on every page and propose fields";

export const FormToolOptions = memo(function FormToolOptions({ kind, onKind, detecting, onDetect, tabOrderOpen, onTabOrder }: FormToolOptionsProps) {
  const help = useId();
  return (
    <div className="bf-formopts" data-testid="form-tool-options">
      <IconRadios label="Field to add" value={kind} options={DRAW_KINDS} onChange={onKind} className="ip-icon-row" />
      <span className="bf-divider" aria-hidden />
      <Button variant="tool" size="xs" iconStart={<DetectIcon />} aria-pressed={!!detecting} onClick={onDetect} data-tip="Detect fields" data-tip-hint={DETECT_HELP} aria-label="Detect fields" aria-describedby={help}>
        Detect
      </Button>
      <span id={help} hidden>
        {DETECT_HELP}
      </span>
      <Button variant="tool" size="xs" iconStart={<TabOrderIcon />} aria-pressed={!!tabOrderOpen} onClick={onTabOrder}>
        Tab order
      </Button>
    </div>
  );
});

export type FieldsChipProps = {
  /** Fields a user can fill (read-only ones excluded). */
  count: number;
  /** Required fields still empty; shown instead of the count once the user has tried to download. */
  requiredEmpty: number;
  nudge: boolean;
  /** Jumps to the next empty field (required first when nudging). */
  onJump: () => void;
};

/** "12 fields" in the top bar; "2 required empty" after a download with gaps (U-F1, AC-233). Never blocks. */
export const FieldsChip = memo(function FieldsChip({ count, requiredEmpty, nudge, onJump }: FieldsChipProps) {
  if (!count) return null;
  const warn = nudge && requiredEmpty > 0;
  return (
    <button type="button" className="bf-fieldschip" data-warn={warn || undefined} onClick={onJump} aria-label={`${warn ? `${requiredEmpty} required ${requiredEmpty === 1 ? "field is" : "fields are"} empty` : `${count} ${count === 1 ? "field" : "fields"}`}. Go to the next empty field`}>
      {warn && <span aria-hidden>⚠</span>}
      {warn ? `${requiredEmpty} required empty` : `${count} ${count === 1 ? "field" : "fields"}`}
    </button>
  );
});
