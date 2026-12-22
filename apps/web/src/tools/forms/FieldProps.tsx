"use client";
/**
 * Field properties popover (U-F4, AC-234 to AC-236): the main controls for the selected field's
 * kind in one row, the rest under "More". Every change goes out as a new form state with a short
 * label for the undo history; the popover itself holds only what is being typed.
 */
import { memo, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { checkFieldName, propsFor, renameField, setCheckboxOn, setDefaultValue, setOptions, suggestsMultiline, type PropKey } from "@/lib/forms/edit";
import { addRadioButton, deleteField, duplicateField, repeatOnAllPages, setMaxLen, setRadioValue, updateField } from "@/lib/forms/model";
import type { FieldStyle, FormField, FormPage, FormState } from "@/lib/forms/types";
import { Button } from "@/components/ui/Button";
import { MinusIcon, PlusIcon } from "@/components/ui/icons";
import { LinkButton } from "@/components/ui/LinkButton";
import { PanelColor, PanelRow, PanelSwitch, PanelText } from "@/components/ui/PanelFields";
import { SegmentedControl, type SegmentOption } from "@/components/ui/SegmentedControl";
import "./forms.css";

export type FieldPropsProps = {
  form: FormState;
  fieldId: string;
  /** The widget that was clicked (radio: which button's value to edit). */
  widgetId?: string;
  pages: FormPage[];
  onChange: (next: FormState, label: string) => void;
  /** After a delete, or Escape. */
  onClose: () => void;
};

/** A border's width as the panel names it: to a hundredth of a point, and 1 pt where the field has a color and no width. Choosing the one already chosen changes nothing, so a file's 0.3333 pt is not rewritten as 0.33. */
const shownWidth = (f: FormField) => +(f.style.borderWidth || 1).toFixed(2);
/** The three widths to choose from, and the field's own where a file brought another (4 pt, 0.5 pt), so the control does not show one of the three for it. */
const borderWidths = (own: number): SegmentOption<string>[] => [...new Set([1, 2, 3, own])].sort((a, b) => a - b).map((n) => ({ value: `${n}`, label: `${n} pt` }));
const ALIGNS: SegmentOption<FieldStyle["align"]>[] = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
];

const KIND_LABEL: Record<FormField["kind"], string> = {
  text: "Text field",
  checkbox: "Checkbox",
  radio: "Radio group",
  dropdown: "Dropdown",
  list: "List",
  signature: "Signature",
  button: "Button",
};

export const FieldProps = memo(function FieldProps({ form, fieldId, widgetId, pages, onChange, onClose }: FieldPropsProps) {
  const f = form.fields.find((x) => x.id === fieldId);
  const uid = useId();
  const [more, setMore] = useState(false);
  if (!f) return null;
  const widget = f.widgets.find((w) => w.id === widgetId) ?? f.widgets[0];
  const { main, more: extra } = propsFor(f.kind);
  const patch = (p: Partial<FormField>, label: string) => onChange(updateField(form, f.id, p), label);
  const style = (p: Partial<FieldStyle>, label: string) => patch({ style: { ...f.style, ...p } }, label);

  const control = (k: PropKey): ReactNode => {
    switch (k) {
      case "name":
        return <NameInput key={k} id={`${uid}-name`} form={form} field={f} label={f.kind === "radio" ? "Group name" : "Name"} onChange={onChange} />;
      case "required":
        return <PanelSwitch key={k} label="Required" checked={f.required} onChange={(v) => patch({ required: v }, v ? "Make field required" : "Make field optional")} />;
      case "readOnly":
        return <PanelSwitch key={k} label="Read-only" checked={f.readOnly} onChange={(v) => patch({ readOnly: v }, v ? "Make field read-only" : "Make field editable")} />;
      case "multiline":
        return <PanelSwitch key={k} label="Multi-line" checked={f.multiline} disabled={f.comb} onChange={(v) => patch({ multiline: v }, "Change multi-line")} />;
      case "comb":
        return <PanelSwitch key={k} label={f.maxLen ? `Comb (${f.maxLen} boxes)` : "Comb (set a max length)"} checked={f.comb} disabled={!f.maxLen} onChange={(v) => patch({ comb: v, multiline: v ? false : f.multiline }, "Change comb")} />;
      case "editable":
        return <PanelSwitch key={k} label="Allow own text" checked={f.editable} onChange={(v) => patch({ editable: v }, "Change dropdown typing")} />;
      case "multiSelect":
        return <PanelSwitch key={k} label="Pick more than one" checked={f.multiSelect} onChange={(v) => patch({ multiSelect: v, value: v ? f.value : (f.value as string[]).slice(0, 1) }, "Change multi-select")} />;
      case "size":
        return (
          <PanelRow key={k} label="Size" className="bf-prop--tight" role="group" aria-label="Text size">
            <span className="ip-stepper ip-stepper--sm" style={{ "--ip-stepper-ch": 5 } as CSSProperties}>
              <button type="button" className="ip-stepper__btn" aria-label="Smaller text" data-tip="Smaller text" disabled={f.style.fontSize > 0 && f.style.fontSize <= 4} onClick={() => style({ fontSize: Math.max(4, (f.style.fontSize || 12) - 1) }, "Change text size")}><MinusIcon size={14} /></button>
              <span className="ip-stepper__value grid place-items-center" aria-live="polite">{f.style.fontSize ? `${f.style.fontSize} pt` : "Auto"}</span>
              <button type="button" className="ip-stepper__btn" aria-label="Larger text" data-tip="Larger text" disabled={f.style.fontSize >= 72} onClick={() => style({ fontSize: Math.min(72, (f.style.fontSize || 12) + 1) }, "Change text size")}><PlusIcon size={14} /></button>
            </span>
            {f.style.fontSize > 0 && (
              <LinkButton kind="inline" onClick={() => style({ fontSize: 0 }, "Fit text to field")}>Auto</LinkButton>
            )}
          </PanelRow>
        );
      case "color":
        return <ColorInput key={k} label="Color" value={f.style.color} onChange={(c) => style({ color: c ?? "#000000" }, "Change text color")} />;
      case "border":
        return (
          // With a border its width shows beside it: the two take two columns, so the track is not squeezed into one.
          <div key={k} className={f.style.border ? "bf-propgroup bf-prop--wide" : "bf-propgroup"}>
            <ColorInput label="Border" value={f.style.border} allowNone onChange={(c) => style({ border: c, borderWidth: c && !f.style.borderWidth ? 1 : f.style.borderWidth }, "Change border")} />
            {f.style.border && (
              <PanelRow label="Width">
                <SegmentedControl look="tabs" className="mp-tabs--xs" label="Border width" value={`${shownWidth(f)}`} options={borderWidths(shownWidth(f))} onChange={(n) => +n !== shownWidth(f) && style({ borderWidth: +n }, "Change border width")} />
              </PanelRow>
            )}
          </div>
        );
      case "background":
        return <ColorInput key={k} label="Fill" value={f.style.background} allowNone onChange={(c) => style({ background: c }, "Change fill")} />;
      case "align":
        return (
          <PanelRow key={k} label="Align" className="bf-prop--wide">
            <SegmentedControl look="tabs" className="mp-tabs--xs" label="Align text" value={f.style.align} options={ALIGNS} onChange={(align) => style({ align }, "Align text")} />
          </PanelRow>
        );
      case "tooltip":
        return <TextInput key={k} label="Tooltip" value={f.tooltip} placeholder="For screen readers" onCommit={(v) => patch({ tooltip: v }, "Change tooltip")} />;
      case "maxLen":
        return (
          <TextInput
            key={k}
            label="Max length"
            inputMode="numeric"
            value={f.maxLen == null ? "" : String(f.maxLen)}
            placeholder="None"
            onCommit={(v) => onChange(setMaxLen(form, f.id, /^\d+$/.test(v.trim()) ? Number(v.trim()) : null), "Change max length")}
          />
        );
      case "default":
        return <DefaultControl key={k} form={form} field={f} widgetOn={widget?.on} onChange={onChange} />;
      case "exportValue":
        return <TextInput key={k} label="Value when checked" value={widget?.on ?? "Yes"} onCommit={(v) => onChange(setCheckboxOn(form, f.id, v), "Change checkbox value")} />;
      case "buttonValue":
        return widget ? (
          <TextInput key={k} label="This button's value" value={widget.on ?? ""} onCommit={(v) => v.trim() && !f.widgets.some((w) => w.id !== widget.id && w.on === v.trim()) && onChange(setRadioValue(form, widget.id, v.trim()), "Change button value")} />
        ) : null;
      case "addButton":
        return (
          <Button key={k} variant="soft" size="xs" onClick={() => onChange(addRadioButton(form, f.id), "Add radio button")}>
            Add button
          </Button>
        );
      case "options":
        return <OptionsEditor key={k} id={`${uid}-opts`} field={f} onCommit={(lines) => onChange(setOptions(form, f.id, lines), "Change options")} />;
      case "repeat":
        return pages.length > 1 ? (
          <Button key={k} variant="soft" size="xs" onClick={() => onChange(repeatOnAllPages(form, f.id, pages), "Repeat field on all pages")}>
            Repeat on all pages
          </Button>
        ) : null;
      case "duplicate":
        return (
          <Button key={k} variant="soft" size="xs" onClick={() => onChange(duplicateField(form, f.id).state, "Duplicate field")}>
            Duplicate
          </Button>
        );
    }
  };

  return (
    <div
      className="bf-props"
      role="dialog"
      aria-label={`${KIND_LABEL[f.kind]} ${f.name}`}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="bf-props-row">
        {main.map(control)}
        <div className="bf-props-actions">
          <Button variant="soft" size="xs" aria-expanded={more} aria-controls={`${uid}-more`} onClick={() => setMore(!more)}>
            More
          </Button>
          <Button
            variant="soft"
            size="xs"
            onClick={() => {
              onChange(deleteField(form, f.id), "Delete field");
              onClose();
            }}
          >
            Delete
          </Button>
        </div>
      </div>
      {suggestsMultiline(f, widget) && (
        <LinkButton kind="inline" className="self-start py-1" onClick={() => patch({ multiline: true }, "Make field multi-line")}>
          Make multi-line
        </LinkButton>
      )}
      {more && (
        <div id={`${uid}-more`} className="bf-props-more">
          {extra.map(control)}
        </div>
      )}
    </div>
  );
});

/**
 * Commits a draft that was typed but not yet committed when the input goes away: a click on the
 * page that closes the popover, or Escape (G-10, G-11). Runs once, on unmount.
 */
function useCommitOnUnmount(pending: () => void) {
  const latest = useRef(pending);
  latest.current = pending;
  useEffect(() => () => latest.current(), []);
}

/**
 * Text as typed, held until it is taken: the focus leaves, Enter, or the panel goes away. Taken once
 * (a blur and the panel's going can come together), and what was taken is forgotten when the value
 * changes under the box (an Undo), so the same text typed again is taken again.
 */
function useDraft(value: string, take: (draft: string) => void) {
  const [draft, setDraft] = useState(value);
  const done = useRef(value);
  useEffect(() => {
    setDraft(value);
    done.current = value;
  }, [value]);
  const commit = () => {
    if (draft === value || draft === done.current) return;
    done.current = draft;
    take(draft);
  };
  useCommitOnUnmount(commit);
  return [draft, setDraft, commit] as const;
}

function NameInput({ id, form, field, label, onChange }: { id: string; form: FormState; field: FormField; label: string; onChange: FieldPropsProps["onChange"] }) {
  const [draft, setDraft] = useState(field.name);
  const done = useRef(field.name);
  // As in useDraft: what was taken is forgotten when the name changes under the box (an Undo).
  useEffect(() => {
    setDraft(field.name);
    done.current = field.name;
  }, [field.name]);
  const check = draft === field.name ? ({ ok: true } as const) : checkFieldName(form, field.id, draft);
  const commit = (name: string) => {
    done.current = name;
    const r = renameField(form, field.id, name);
    if (r.check.ok && r.state !== form) onChange(r.state, "Rename field");
  };
  useCommitOnUnmount(() => {
    if (draft !== field.name && draft !== done.current && check.ok) commit(draft);
  });
  return (
    <PanelText id={id} label={label} className="bf-prop--name" value={draft} invalid={!check.ok} describedBy={!check.ok ? `${id}-note` : undefined} onChange={setDraft} onCommit={() => (check.ok ? commit(draft) : undefined)}>
      {!check.ok && (
        <p id={`${id}-note`} className="bf-note">
          <span aria-hidden>⚠</span> {check.reason === "empty" ? "A name is needed." : check.reason === "dot" ? "Names cannot have a dot." : "Another field has this name."}{" "}
          <LinkButton
            kind="inline"
            onClick={() => {
              setDraft(check.suggestion);
              commit(check.suggestion);
            }}
          >
            Use {check.suggestion}
          </LinkButton>
        </p>
      )}
    </PanelText>
  );
}

function TextInput({ label, value, placeholder, inputMode, onCommit }: { label: string; value: string; placeholder?: string; inputMode?: "numeric"; onCommit: (v: string) => void }) {
  const id = useId();
  const [draft, setDraft, commit] = useDraft(value, onCommit);
  return <PanelText id={id} label={label} value={draft} placeholder={placeholder} inputMode={inputMode} onChange={setDraft} onCommit={commit} />;
}

function ColorInput({ label, value, allowNone, onChange }: { label: string; value: string | null; allowNone?: boolean; onChange: (v: string | null) => void }) {
  const id = useId();
  return (
    <PanelColor id={id} label={label} value={value} onChange={onChange}>
      {allowNone && value != null && (
        <LinkButton kind="inline" onClick={() => onChange(null)}>
          None
        </LinkButton>
      )}
    </PanelColor>
  );
}

function DefaultControl({ form, field: f, widgetOn, onChange }: { form: FormState; field: FormField; widgetOn?: string; onChange: FieldPropsProps["onChange"] }) {
  if (f.kind === "checkbox")
    return <PanelSwitch label="Checked by default" checked={!!f.defaultValue} onChange={(v) => onChange(setDefaultValue(form, f.id, v ? (widgetOn ?? "Yes") : ""), "Change default")} />;
  if (f.kind === "radio")
    return <PanelSwitch label="This button by default" checked={!!widgetOn && f.defaultValue === widgetOn} onChange={(v) => onChange(setDefaultValue(form, f.id, v ? (widgetOn ?? "") : ""), "Change default")} />;
  return <TextInput label="Default value" value={String(f.defaultValue)} onCommit={(v) => onChange(setDefaultValue(form, f.id, v), "Change default")} />;
}

/** One option per line; the field's default is picked below the box. */
function OptionsEditor({ id, field, onCommit }: { id: string; field: FormField; onCommit: (lines: string[]) => void }) {
  const [draft, setDraft, commit] = useDraft(field.options.join("\n"), (text) => onCommit(text.split(/\r?\n/)));
  return (
    <PanelText id={id} label="Options, one per line" className="bf-prop--options" rows={Math.min(6, Math.max(3, field.options.length))} value={draft} onChange={setDraft} onCommit={commit} />
  );
}
