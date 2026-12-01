"use client";

import { SPORT_GROUPS, SPORTS, type Sport } from "@/lib/analysis/sports";
import { Select } from "@/components/ui";

export function SportSelect({ value, onChange, name }: { value: string; onChange?: (s: Sport) => void; name?: string }) {
  return (
    <Select name={name} value={value} onChange={(e) => onChange?.(e.target.value as Sport)} className="h-9 py-1">
      {SPORT_GROUPS.map((g) => (
        <optgroup key={g.key} label={g.label}>
          {g.sports.map((s) => (
            <option key={s} value={s}>
              {SPORTS[s].label}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}
