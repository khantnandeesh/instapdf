"use client";
import { MoreOptions } from "@/components/page-select/MoreOptions";
import { OptionFields } from "@/components/tool-flow/OptionFields";
import { Select } from "@/components/ui/Select";
import { changedCount } from "./changed";
import type { OfficeMoreProps } from "./kind";

/**
 * The choices a PDF to Office tool keeps one press away (kind.ts `more`): the shared More options button
 * with its count of changed choices, and each choice as a list under its name. Its own file, so only a
 * tool that has such choices loads it (Excel; Word and PowerPoint do not).
 */
export function OfficeMore({ choices, value, onChange, disabled }: OfficeMoreProps) {
  return (
    <MoreOptions
      changed={changedCount(choices, value)}
      disabled={disabled}
      onReset={() => choices.forEach(([key, choice]) => onChange(key, choice.initial))}
      content={{
        extra: (
          <OptionFields>
            {choices.map(([key, choice]) => (
              <Select key={key} id={`office-${key}`} label={choice.label} value={value[key]} options={choice.options} onChange={(v) => onChange(key, v)} />
            ))}
          </OptionFields>
        ),
      }}
    />
  );
}
