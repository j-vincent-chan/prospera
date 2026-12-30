/**
 * Correcting your own record in the Investigator view (investigator plan,
 * step 7; since 2026-12-30 where each record is listed, under Research,
 * Grants and Clinical Trials, and no longer on a page of its own). Pure.
 *
 * What can be corrected, what each correction changes and where a change
 * stands are worked out in `record/model.ts`. This adds two things:
 *
 *   - each change beside the record it is on, so that it can be undone there;
 *   - what Today's funding shows from the list as it stands, and what it
 *     would show without the person's changes. Both are worked out by the
 *     rules Today uses (`time.ts`), so the two pages cannot disagree.
 *
 * It also speaks to someone who came by their own account, not by a link.
 */
import type { HolidayCalendar } from "@/lib/orbit/dates";
import { buildMeFunding } from "@/lib/orbit/investigator/time";
import type { TimeItem } from "@/lib/orbit/investigator/time-layout";
import { buildRecordPage, type RecordFacts, type RecordPage } from "@/lib/orbit/record/model";
import { applyCorrections, dayWord, type CorrectionField, type RecordKind } from "@/lib/orbit/record/rules";

/** One line of Today's funding. `now` is null where a change took it off; `was` is null where no change moved it. */
export type FundingLine = { id: string; title: string; now: string | null; was: string | null };
/** One change that shows on a record: "The end date: August 31, 2028. NIH says: August 31, 2027." */
export type RowChange = { id: string; line: string };

export type MeRecord = RecordPage & {
  /** By kind and key: "grant:<key>". */
  made: Record<string, RowChange[]>;
  /** Null where there are no grants to work from. */
  funding: { lines: FundingLine[]; note: string | null } | null;
};

const headOf = (i: TimeItem): string => (i.kind === "renewal" && i.due ? dayWord(i.due) : i.head);
/** As it reads after "before your changes:". */
const wasOf = (i: TimeItem): string => headOf(i).replace(/^(Ends|No) /, (w) => w.toLowerCase());

/** Pure. Today's funding with the changes and without them, line by line, in Today's order. */
export function fundingLines(after: readonly TimeItem[], before: readonly TimeItem[]): FundingLine[] {
  const was = new Map(before.map((i) => [i.id, i]));
  const now = new Set(after.map((i) => i.id));
  return [
    ...after.map((i): FundingLine => {
      const b = was.get(i.id);
      return { id: i.id, title: i.title, now: headOf(i), was: b ? (headOf(b) === headOf(i) ? null : wasOf(b)) : "not shown" };
    }),
    ...before.filter((i) => !now.has(i.id)).map((i): FundingLine => ({ id: i.id, title: i.title, now: null, was: wasOf(i) })),
  ];
}

/** Where a change to each kind of record is seen, beyond this page. Said before the person saves. */
const AFFECTS: Partial<Record<RecordKind, Partial<Record<CorrectionField, string>>>> = {
  grant: {
    end_date: "The funding bar on New Opportunities and your career line move to the new date, and so does the advice about when to renew. The date NIH lists stays on file beside yours.",
    counted_as: "Whether New Opportunities shows this award as your own funding or as a shared program. A shared program is not counted toward the date your own funding ends.",
    not_mine: "This award leaves New Opportunities and your Grants page, and your funding dates are worked out without it. It stays listed under your changes, where you can undo this.",
  },
  paper: { not_mine: "This paper stops being counted as yours: in your counts, your themes and your career line. It stays listed under your changes, where you can undo this." },
};

/** Pure. */
export function buildMeRecord(facts: RecordFacts, calendar: HolidayCalendar): MeRecord {
  const page = buildRecordPage(facts);
  const { office, today, record } = facts;
  const laid = record ? applyCorrections(record, facts.corrections ?? [], { who: null, today }) : null;

  const made: Record<string, RowChange[]> = {};
  for (const a of laid?.applied ?? []) (made[`${a.kind}:${a.key}`] ??= []).push({ id: a.id, line: a.line });

  const work = (grants: NonNullable<typeof record>["grants"]) => buildMeFunding({ state: "ready", grants }, today, calendar);
  const after = record?.grants && laid ? work(laid.record.grants) : null;
  return {
    ...page,
    lead: "What Prospera says about you rests on these records. If something is wrong, fix it here.",
    who: `${office} and the Atlas team, who keep the shared record Prospera reads from, see a change you make. Nobody else does.`,
    none: facts.state === "not_in_atlas" ? `Atlas does not hold a record for you yet, so there is nothing to correct here. ${office} can ask for you to be added.` : page.none,
    forms: Object.fromEntries(Object.entries(page.forms).map(([k, forms]) => [k, forms.map((f) => ({ ...f, affects: AFFECTS[k as RecordKind]?.[f.field] ?? f.affects }))])) as RecordPage["forms"],
    made,
    funding: after ? { lines: fundingLines(after.items, work(record!.grants).items), note: after.note } : null,
  };
}
