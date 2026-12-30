/**
 * Who and what stands in each field of science (Insights, step 7c). Pure:
 * records in, facts out. No Supabase, no clock.
 *
 * People are placed by `fieldsOfPerson`, and notices by the subjects a
 * reading gave them (`notice-subjects.ts`). Here the two are put side by
 * side, once, for every place that shows a field: the Positioning findings,
 * the Field view and Ahead's grouping. So a count is the same in all three.
 *
 * A notice nobody has read for its subjects is "not read yet". It is never
 * "about something else", and it is always counted and said. A notice that
 * pays for a service and not for research is left out of a field's count,
 * and that is said too.
 *
 * Fields are listed in order, by open notices for each person. People never
 * are: they are listed by name.
 */
import type { BriefingFacts } from "@/lib/orbit/insights/briefing";
import { joinOf, type Together } from "@/lib/orbit/connections/together";
import { calendarDaysBetween, countOf, shortDate, workingDaysBetween } from "@/lib/orbit/dates";
import { foldMeshName } from "@/lib/fit/topic/notice-mesh";
import { FIELDS, type FieldKey } from "@/lib/orbit/insights/field-list";
import type { PersonFields, ShelfKey } from "@/lib/orbit/insights/fields";
import type { NoticeKind } from "@/lib/orbit/insights/notice-subjects";
import { BRIDGE_PAIRS, BRIDGE_PAPER_SHARE, BRIDGE_PEOPLE, PICTURE_DAYS, QUIET_NOTICES, QUIET_PEOPLE, QUIET_UNREAD_SHARE, THIN_BENCH, THIN_NOTICES } from "@/lib/orbit/insights/rules";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { controlOf } from "@/lib/orbit/opportunity/model";
import { ORBIT_ROOT, withCommunity } from "@/lib/orbit/paths";
import { RUNUP_DAYS } from "@/lib/orbit/runup";
import { OPEN_STATES } from "@/lib/orbit/state";

// ---------------------------------------------------------------------------
// The facts
// ---------------------------------------------------------------------------

/** What a notice was read to be about. */
export type NoticeField = { kind: NoticeKind; shelves: ShelfKey[]; /** Null where the reading did not say. */ research: boolean | null; subjects: string[]; quote: string | null };

export type FieldFacts = {
  names: ReadonlyMap<ShelfKey, string>;
  /** By Prospera's id. Someone who is not here is not in Atlas. */
  people: ReadonlyMap<string, PersonFields>;
  /** Only the notices that were read. */
  notices: ReadonlyMap<string, NoticeField>;
  /** Subject headings that name who was studied, how or where, and no science (`labelsOf`). */
  labels: ReadonlySet<string>;
};

const ORDER = new Map<string, number>(FIELDS.map((f, i) => [f.key, i]));
const GENERAL: ReadonlySet<string> = new Set(FIELDS.filter((f) => "general" in f && f.general).map((f) => f.key));
/** Pure. Laboratory and data work that serves every field. It is shown, and no finding is made of it. */
export const isGeneral = (key: ShelfKey): boolean => GENERAL.has(key);
const placeOf = (key: ShelfKey): number => ORDER.get(key) ?? ORDER.size;

/** Pure. A field inside a sentence: "cancer and tumor immunity", but "T and B cells". */
export const inSentence = (name: string): string => (/^[A-Z][a-z]/.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name);

/** Pure. The parts of the subject tree that make a field, by their headings there. Null for a shelf the tree itself names. */
export function branchesOf(key: ShelfKey): string[] | null {
  const f = FIELDS.find((x) => x.key === (key as FieldKey));
  return f ? Array.from(new Set(f.branches.map(([, heading]) => heading as string))) : null;
}

/** Pure. A field's key as a finding's stored name can hold it. */
export const plainKey = (key: ShelfKey): string => key.replace(":", ".");

// ---------------------------------------------------------------------------
// People and notices, field by field
// ---------------------------------------------------------------------------

export type FieldHere = {
  key: ShelfKey;
  name: string;
  general: boolean;
  /** In scope, by name. */
  people: Array<{ id: string; name: string }>;
  /** Open now, and paying for research as far as is known. The nearest date first, then those with none. */
  notices: CatalogNotice[];
  /** Open, and paying for something else. In no count. */
  services: number;
  /** Announced and not open yet. In no count. */
  forecasts: number;
};

export type FieldMap = {
  fields: FieldHere[];
  people: { placed: number; notInAtlas: number; unplaced: number };
  notices: { open: number; placed: number; any: number; elsewhere: number; unsettled: number; unread: number };
};

/** Pure. The date a notice is worked to, or null where it has none ahead. */
export function dateOf(n: CatalogNotice, facts: Pick<BriefingFacts, "today" | "internal">): string | null {
  const { control } = controlOf(n, facts.internal?.get(n.id) ?? null, facts.today);
  return control && control >= facts.today ? control : null;
}

/** Pure. Everyone in scope and every open notice, in their fields. `open` is the page's own list of open notices. */
export function fieldMap(facts: BriefingFacts, f: FieldFacts, open: readonly CatalogNotice[]): FieldMap {
  const at = new Map<ShelfKey, FieldHere>();
  const get = (key: ShelfKey): FieldHere => {
    const had = at.get(key);
    if (had) return had;
    const made: FieldHere = { key, name: f.names.get(key) ?? key, general: isGeneral(key), people: [], notices: [], services: 0, forecasts: 0 };
    at.set(key, made);
    return made;
  };
  const people = { placed: 0, notInAtlas: 0, unplaced: 0 };
  for (const p of [...(facts.people ?? [])].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))) {
    const own = f.people.get(p.id);
    if (!own) people.notInAtlas += 1;
    else if (!own.placed.length) people.unplaced += 1;
    else people.placed += 1;
    for (const { field } of own?.placed ?? []) get(field).people.push({ id: p.id, name: p.name });
  }
  const notices = { open: open.length, placed: 0, any: 0, elsewhere: 0, unsettled: 0, unread: 0 };
  const dates = new Map(open.map((n) => [n.id, dateOf(n, facts) ?? "9999"]));
  for (const n of [...open].sort((a, b) => dates.get(a.id)!.localeCompare(dates.get(b.id)!) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id))) {
    const read = f.notices.get(n.id);
    if (!read) notices.unread += 1;
    else if (read.kind === "any") notices.any += 1;
    else if (read.kind === "unsettled") notices.unsettled += 1;
    else if (read.kind === "outside" || !read.shelves.length) notices.elsewhere += 1;
    else {
      notices.placed += 1;
      for (const key of read.shelves) {
        if (read.research === false) get(key).services += 1;
        else get(key).notices.push(n);
      }
    }
  }
  for (const n of Array.from(facts.notices?.values() ?? [])) if (n.bucket === "forecasted") for (const key of f.notices.get(n.id)?.shelves ?? []) get(key).forecasts += 1;
  const fields = Array.from(at.values()).sort((a, b) => perPerson(b) - perPerson(a) || placeOf(a.key) - placeOf(b.key) || a.name.localeCompare(b.name));
  return { fields, people, notices };
}

/** Open notices for each person. A field with nobody in it comes last, whatever is open. */
const perPerson = (f: FieldHere): number => (f.people.length ? f.notices.length / f.people.length : -1);

/** Pure. Many notices and few people. */
export const thinFields = (map: FieldMap): FieldHere[] => map.fields.filter((f) => !f.general && f.people.length > 0 && f.people.length <= THIN_BENCH && f.notices.length >= THIN_NOTICES);

/** Pure. Whether enough of the catalog was read to call any field quiet. */
export const quietKnown = (map: FieldMap): boolean => map.notices.open > 0 && map.notices.unread <= map.notices.open * QUIET_UNREAD_SHARE;

/** Pure. Many people and next to nothing open, the most people first. Empty while too much of the catalog is unread to say so. */
export const quietFields = (map: FieldMap): FieldHere[] => (quietKnown(map) ? map.fields.filter((f) => !f.general && f.people.length >= QUIET_PEOPLE && f.notices.length <= QUIET_NOTICES).sort((a, b) => b.people.length - a.people.length || placeOf(a.key) - placeOf(b.key)) : []);

// ---------------------------------------------------------------------------
// Marks
// ---------------------------------------------------------------------------

export const FIT_MARKS = ["close_fit", "worth_checking", "possible_lead", "nobody", "not_assessed", "unknown"] as const;
export type FitMark = (typeof FIT_MARKS)[number];
export const FIT_MARK_WORD: Record<FitMark, string> = { close_fit: "Someone is a close fit", worth_checking: "Worth checking, and no close fit", possible_lead: "Possible lead", nobody: "Nobody in range", not_assessed: "Not assessed yet", unknown: "Fit could not be read" };

export const REACH_MARKS = ["message", "none", "no_record", "unknown"] as const;
export type ReachMark = (typeof REACH_MARKS)[number];
export const REACH_MARK_WORD: Record<ReachMark, string> = { message: "Message on record", none: "No message on record", no_record: "No verified record, so nobody has read them against a notice", unknown: "Messages could not be read" };

/** Pure. Makes the function that says how the people in scope stand to a notice. `asked` is null where that could not be read. */
export function noticeMarks(facts: BriefingFacts, moving: ReadonlySet<string>): (id: string) => { fit: FitMark; asked: boolean | null } {
  const people = new Set((facts.people ?? []).map((p) => p.id));
  const strong = new Set<string>();
  const inRange = new Set<string>();
  for (const p of facts.pairs) {
    if (!people.has(p.personId) || !OPEN_STATES.has(p.state)) continue;
    inRange.add(p.opportunityId);
    if (p.tier === "strong") strong.add(p.opportunityId);
  }
  const readable = facts.matching === "ready" && facts.standingRead;
  return (id) => {
    const asked = facts.standingRead ? moving.has(id) : null;
    if (!readable) return { fit: "unknown", asked };
    if (strong.has(id)) return { fit: "close_fit", asked };
    if (inRange.has(id)) return { fit: "worth_checking", asked };
    if (facts.leads?.has(id)) return { fit: "possible_lead", asked };
    if (facts.coverage?.waiting.has(id)) return { fit: "not_assessed", asked };
    // Nobody found is nobody there only when everything was read.
    return { fit: facts.coverage && !facts.cutShort ? "nobody" : "unknown", asked };
  };
}

/** Pure. What is on record between this office and one person. */
export function reachMark(facts: BriefingFacts, id: string): ReachMark {
  if (facts.messages?.written.has(id)) return "message";
  if (facts.withRecord && !facts.withRecord.has(id)) return "no_record";
  return facts.messages ? "none" : "unknown";
}

// ---------------------------------------------------------------------------
// The picture of one field
// ---------------------------------------------------------------------------

/** Places run from -1 to 1 across the picture. */
export type FieldPicture = {
  people: Array<{ x: number; y: number; mark: ReachMark }>;
  notices: Array<{ x: number; y: number; fit: FitMark; asked: boolean }>;
  /** How far out the usual run-up for a large application reaches. */
  runup: number;
};

const CENTRE = 0.27;
const [NEAR, FAR] = [0.38, 0.95];
/** Successive turns of this angle never line up, so marks at one distance stay apart. */
const TURN = Math.PI * (3 - Math.sqrt(5));
const round = (n: number): number => Math.round(n * 1000) / 1000;
const at = (r: number, i: number) => ({ x: round(r * Math.cos(i * TURN - Math.PI / 2)), y: round(r * Math.sin(i * TURN - Math.PI / 2)) });

/** Pure. How far out a day stands: today is nearest, a year or no date is the edge. */
export const outAt = (days: number | null): number => (days == null ? FAR : NEAR + (FAR - NEAR) * Math.min(1, Math.max(0, days) / PICTURE_DAYS));

/** Pure. The calendar days that hold the usual run-up for a large application, from today. */
export function runupDays(facts: Pick<BriefingFacts, "today" | "calendar">): number {
  const day = new Date(`${facts.today}T12:00:00Z`);
  for (let n = 1; ; n++) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (n > 120 || workingDaysBetween(facts.today, day.toISOString().slice(0, 10), facts.calendar) >= RUNUP_DAYS.large) return n;
  }
}

/** Pure. People at the centre, open notices around them, nearer as their dates near. */
export function pictureOf(field: FieldHere, facts: BriefingFacts, marksOf: ReturnType<typeof noticeMarks>, runup: number): FieldPicture {
  const n = field.people.length;
  return {
    people: field.people.map((p, i) => ({ ...at(n < 2 ? 0 : CENTRE * Math.sqrt((i + 0.5) / n), i), mark: reachMark(facts, p.id) })),
    notices: field.notices.map((x, i) => {
      const date = dateOf(x, facts);
      const { fit, asked } = marksOf(x.id);
      return { ...at(outAt(date ? calendarDaysBetween(facts.today, date) : null), i), fit, asked: asked === true };
    }),
    runup: round(outAt(runup)),
  };
}

// ---------------------------------------------------------------------------
// Why each is there
// ---------------------------------------------------------------------------

const listOf = (parts: readonly string[]): string => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);

/** Pure. "Placed by the theme Autoimmune Diseases, 14 papers in ten years." */
export function personWhy(own: PersonFields | undefined, key: ShelfKey): string {
  const p = own?.placed.find((x) => x.field === key);
  return p ? `Placed by the ${p.themes.length === 1 ? "theme" : "themes"} ${listOf(p.themes)}, ${countOf(p.papers, "paper")} in ten years.` : "";
}

/** Pure. "About Asthma. “…”", with the words the reading rests on. */
export const noticeWhy = (n: NoticeField | undefined): string => (n?.subjects.length ? `About ${listOf(n.subjects)}.${n.quote ? ` “${n.quote}”` : ""}` : "");

/** Pure. "Due Mar 5", "Internal deadline Jan 20", or the sponsor's own words where there is no date. */
export function dueLine(n: CatalogNotice, facts: Pick<BriefingFacts, "today" | "internal">): string {
  const date = dateOf(n, facts);
  if (!date) return n.dueNote ?? "No date listed";
  const internal = controlOf(n, facts.internal?.get(n.id) ?? null, facts.today).internal;
  return `${internal ? "Internal deadline" : "Due"} ${shortDate(date, facts.today)}${date.slice(0, 4) === facts.today.slice(0, 4) ? "" : `, ${date.slice(0, 4)}`}`;
}

// ---------------------------------------------------------------------------
// Bridges
// ---------------------------------------------------------------------------

type Named = { id: string; name: string };
export type Bridge = { a: FieldHere; b: FieldHere; pairs: Array<{ a: Named; b: Named; subjects: string[] }>; papers: number };

/** Pure. Two fields whose people share subjects and few papers. A pair is one person from each, neither of them in both. */
export function bridgesOf(map: FieldMap, together: Together, labels: ReadonlySet<string>): Bridge[] {
  const fields = map.fields.filter((f) => !f.general && f.people.length >= BRIDGE_PEOPLE);
  const out: Bridge[] = [];
  fields.forEach((a, i) => {
    const inA = new Set(a.people.map((p) => p.id));
    for (const b of fields.slice(i + 1)) {
      const inB = new Set(b.people.map((p) => p.id));
      const pairs: Bridge["pairs"] = [];
      let papers = 0;
      for (const x of a.people) {
        if (inB.has(x.id)) continue;
        for (const y of b.people) {
          if (inA.has(y.id)) continue;
          const join = joinOf(together, x.id, y.id);
          if (join?.papers) papers += 1;
          else {
            // Two people who only share a population or a study method do not share a science.
            const subjects = (join?.subjects ?? []).filter((s) => !labels.has(foldMeshName(s)));
            if (subjects.length) pairs.push({ a: x, b: y, subjects });
          }
        }
      }
      if (pairs.length >= BRIDGE_PAIRS && papers <= pairs.length * BRIDGE_PAPER_SHARE) out.push({ a, b, pairs, papers });
    }
  });
  return out.sort((x, y) => y.pairs.length - x.pairs.length || x.a.name.localeCompare(y.a.name) || x.b.name.localeCompare(y.b.name));
}

// ---------------------------------------------------------------------------
// The address of the Field view
// ---------------------------------------------------------------------------

export const FIELD_LENSES = ["unasked", "quiet", "bridges"] as const;
export type FieldLens = (typeof FIELD_LENSES)[number];
export const FIELD_LENS_WORD: Record<FieldLens, string> = { unasked: "Unasked fits", quiet: "Quiet strengths", bridges: "Bridges" };
export type FieldRequest = { lens: FieldLens | null; /** A shelf's key, not yet checked against what is there. */ field: string | null };
export const DEFAULT_FIELD: FieldRequest = { lens: null, field: null };

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
/** Pure. A field's key from an address. Anything that could not be one is none chosen. */
export const fieldParam = (v: string | string[] | undefined): string | null => (/^[a-z0-9_]{1,40}$|^mesh:[A-Z]\d{2}$/.test(one(v)) ? one(v) : null);

/** Pure. */
export function readFieldRequest(params: Record<string, string | string[] | undefined> | null | undefined): FieldRequest {
  const lens = one(params?.lens);
  return { lens: (FIELD_LENSES as readonly string[]).includes(lens) ? (lens as FieldLens) : null, field: fieldParam(params?.field) };
}

/** Pure. A value at its default is left out. */
export function fieldHref(request: FieldRequest, slug: string | null): string {
  const query = new URLSearchParams({ view: "field" });
  if (request.lens) query.set("lens", request.lens);
  if (request.field) query.set("field", request.field);
  return withCommunity(`${ORBIT_ROOT}/landscape?${query.toString()}`, slug);
}
