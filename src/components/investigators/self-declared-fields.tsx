"use client";

import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils/cn";
import {
  MATERIALS_GROUPS,
  MATERIALS_LABEL,
  SELF_DECLARED_FAMILY_ROWS,
  SELF_DECLARED_RATINGS,
  type MaterialsKind,
  type ParadigmFamily,
  type SelfDeclaredFormValue,
  type SelfDeclaredRating,
} from "@/lib/fit/self-declared";

/** The two looks: the light screens' (unchanged), and Orbit's for the dark onboarding page. */
const LOOK = {
  day: {
    heading: "mb-1 mt-0 text-dense font-medium text-ink",
    note: "mb-2 mt-0 text-meta leading-normal text-ink-muted",
    table: "w-full border-collapse text-dense",
    headRow: "text-left text-meta text-ink-muted",
    row: "border-t border-line-row",
    rowLabel: "block text-ink",
    rowHint: "block text-meta leading-normal text-ink-muted",
    radio: "mt-1 accent-navy",
    legend: "mb-1 text-meta font-medium uppercase text-ink-muted",
    option: "flex items-center gap-2 text-dense text-ink-body",
  },
  night: {
    heading: "mb-1 text-[15px] font-semibold text-orbit-ink",
    note: "mb-3 text-[13.5px] leading-normal text-orbit-muted",
    table: "w-full border-collapse text-[14.5px]",
    headRow: "text-left text-[12.5px] text-orbit-muted",
    row: "border-t border-orbit-rule",
    rowLabel: "block text-orbit-ink",
    rowHint: "block text-[13px] leading-normal text-orbit-muted",
    radio: "mt-1 size-[18px] cursor-pointer accent-[rgb(var(--orbit-act))]",
    legend: "mb-1.5 font-orbit-mono text-[10.5px] font-medium uppercase tracking-[0.07em] text-orbit-muted",
    option: "flex min-h-[32px] cursor-pointer items-center gap-2.5 text-[14.5px] text-orbit-text",
  },
} as const;

const NIGHT_BOX = "size-[18px] shrink-0 cursor-pointer accent-[rgb(var(--orbit-act))]";
const NIGHT_AREA = "min-h-[92px] w-full resize-y rounded-[7px] border border-orbit-line bg-orbit-ground px-3 py-2 text-[16px] leading-[1.45] text-orbit-ink placeholder:text-orbit-muted/70";
const DIRECTIONS_HELP = "One per line. Opens Exploratory suggestions in that direction; it never raises a tier on its own.";
const DIRECTIONS_PLACEHOLDER = "implementation science\nhuman tissue work in IBD";

/**
 * "How do you do research?" (PR 0.7, D5 wording): the seven-family rating
 * grid, the materials checklist and "Directions I'm moving toward". Shared by
 * the onboarding step and the edit-investigator sheet; the sheet also shows
 * the do-not-suggest list. An unrated row stores nothing, so "Not my work" is
 * an answer, not a default.
 *
 * `tone="night"` draws it for the dark onboarding page, inside Orbit's
 * colors: the same questions and wording, Orbit's controls in place of the
 * light screens' ones. Left out, nothing about the light form changes.
 */
export function SelfDeclaredFields({
  value,
  onChange,
  showDoNotSuggest = false,
  labelSize = 13,
  tone = "day",
}: {
  value: SelfDeclaredFormValue;
  onChange: (next: SelfDeclaredFormValue) => void;
  showDoNotSuggest?: boolean;
  labelSize?: 13 | 12;
  tone?: "day" | "night";
}) {
  const uid = useId();
  const night = tone === "night";
  const look = LOOK[tone];
  const setRating = (family: ParadigmFamily, rating: SelfDeclaredRating) => onChange({ ...value, paradigm: { ...value.paradigm, [family]: rating } });
  const toggleMaterial = (kind: MaterialsKind, on: boolean) =>
    onChange({ ...value, materials: on ? [...value.materials, kind] : value.materials.filter((k) => k !== kind) });
  const toggleExclude = (family: ParadigmFamily, on: boolean) =>
    onChange({ ...value, do_not_suggest: on ? [...value.do_not_suggest, family] : value.do_not_suggest.filter((f) => f !== family) });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className={look.heading}>How you do research</p>
        <p className={look.note}>
          Rate each way of working. Suggestions are gated on this; leave a row blank if you&apos;d rather not say.
        </p>
        <div className="overflow-x-auto">
          <table className={look.table}>
            <thead>
              <tr className={look.headRow}>
                <th className="py-1.5 pr-3 font-medium">Way of working</th>
                {SELF_DECLARED_RATINGS.map((r) => (
                  <th key={r.value} className="w-[84px] py-1.5 text-center font-medium">{r.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SELF_DECLARED_FAMILY_ROWS.map((row) => (
                <tr key={row.family} className={look.row}>
                  <td className="py-2 pr-3 align-top">
                    <span className={look.rowLabel}>{row.label}</span>
                    <span className={look.rowHint}>{row.hint}</span>
                  </td>
                  {SELF_DECLARED_RATINGS.map((r) => (
                    <td key={r.value} className="py-2 text-center align-top">
                      <input
                        type="radio"
                        name={`${uid}-${row.family}`}
                        value={r.value}
                        checked={value.paradigm[row.family] === r.value}
                        onChange={() => setRating(row.family, r.value)}
                        aria-label={`${row.label}: ${r.label}`}
                        className={look.radio}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <p className={cn(look.heading, night && "mb-3")}>Materials and data you work with</p>
        <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
          {MATERIALS_GROUPS.map((g) => (
            <fieldset key={g.key} className="m-0 min-w-0 border-0 p-0">
              <legend className={look.legend}>{g.label}</legend>
              <div className="flex flex-col gap-1">
                {g.kinds.map((kind) => (
                  <label key={kind} className={look.option}>
                    {night ? (
                      <input type="checkbox" className={NIGHT_BOX} checked={value.materials.includes(kind)} onChange={(e) => toggleMaterial(kind, e.target.checked)} />
                    ) : (
                      <Checkbox checked={value.materials.includes(kind)} onChange={(e) => toggleMaterial(kind, e.target.checked)} />
                    )}
                    {MATERIALS_LABEL[kind]}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      </div>

      {night ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${uid}-directions`} className="text-[13px] font-semibold text-orbit-text">
            Directions I&apos;m moving toward
          </label>
          <textarea
            id={`${uid}-directions`}
            aria-describedby={`${uid}-directions-help`}
            value={value.aspirations}
            onChange={(e) => onChange({ ...value, aspirations: e.target.value })}
            className={NIGHT_AREA}
            placeholder={DIRECTIONS_PLACEHOLDER}
          />
          <p id={`${uid}-directions-help`} className="text-[13px] leading-normal text-orbit-muted">
            {DIRECTIONS_HELP}
          </p>
        </div>
      ) : (
        <Field label="Directions I'm moving toward" labelSize={labelSize} help={DIRECTIONS_HELP}>
          {({ id }) => (
            <Textarea id={id} value={value.aspirations} onChange={(e) => onChange({ ...value, aspirations: e.target.value })} className="min-h-[72px]" placeholder={DIRECTIONS_PLACEHOLDER} />
          )}
        </Field>
      )}

      {showDoNotSuggest ? (
        <div>
          <p className="mb-1 mt-0 text-dense font-medium text-ink">Don&apos;t suggest</p>
          <p className="mb-2 mt-0 text-meta leading-normal text-ink-muted">Notices that are mainly about these are excluded outright.</p>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {SELF_DECLARED_FAMILY_ROWS.map((row) => (
              <label key={row.family} className="flex items-center gap-2 text-dense text-ink-body">
                <Checkbox checked={value.do_not_suggest.includes(row.family)} onChange={(e) => toggleExclude(row.family, e.target.checked)} />
                {row.label}
              </label>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
