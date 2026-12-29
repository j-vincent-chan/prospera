/**
 * "Your record" (profile spec, section 12): what an investigator can correct
 * on their own papers, grants and studies, what each correction changes, and
 * how a correction is laid over the source's record until Atlas takes it in.
 *
 * Pure: no database, no network. The store (`store.ts`) keeps the rows, the
 * actions check a correction here before one is kept, and both the person's
 * own page and the profile of the office that gave them the link show the
 * record through `applyCorrections`.
 *
 * What holds here:
 *   - A correction is always one of a fixed set of answers, or a date. The
 *     only free words are the note, and a note changes nothing on screen.
 *   - The value "the source says" is read from the server's own copy of the
 *     record, never taken from the request.
 *   - Matching never sees a correction. It changes what a page shows, and
 *     what is worked out for that page from the record.
 */
import { shortDate } from "@/lib/orbit/dates";
import { sharedAward } from "@/lib/orbit/people/award-kind";
import { ledRole, roleWord, type GrantRow, type ResearchPaper, type ResearchRecord, type TrialRow } from "@/lib/orbit/people/research";

export const RECORD_KINDS = ["paper", "grant", "trial"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export const CORRECTION_FIELDS = ["not_mine", "part", "theme", "end_date", "counted_as", "status", "other", "add"] as const;
export type CorrectionField = (typeof CORRECTION_FIELDS)[number];

/** What can be corrected on each kind of record, in the order the page offers it (spec section 12). */
export const FIELDS_OF: Record<RecordKind, readonly CorrectionField[]> = {
  paper: ["not_mine", "part", "theme", "other"],
  grant: ["end_date", "part", "counted_as", "not_mine", "other"],
  trial: ["status", "part", "not_mine", "other"],
};

export const NOTE_MAX = 600;
export const ADD_MAX = 300;
/** A person keeps at most this many corrections in one day, and this many in force at once. Past either, the page asks them to write to the office. */
export const MAX_A_DAY = 60;
export const MAX_IN_FORCE = 400;

export type AtlasAnswer = { status: "accepted" | "declined" | "asked"; reason: string | null; decidedAt: string | null };

export type Correction = {
  id: string;
  kind: RecordKind;
  /** The PubMed number, the award's key or the registry number. Null for a record to add. */
  key: string | null;
  /** The record's title as it stood. */
  label: string;
  field: CorrectionField;
  oldValue: string | null;
  newValue: string | null;
  note: string | null;
  createdAt: string;
  undoneAt: string | null;
  /** Undone because a later correction of the same field took its place. */
  replaced: boolean;
  sentAt: string | null;
  atlas: AtlasAnswer | null;
};

export type CorrectionState = "saved" | "sent" | "asked" | "accepted" | "declined" | "undone" | "replaced";

/** Pure. Where a correction stands. */
export function correctionState(c: Pick<Correction, "undoneAt" | "replaced" | "sentAt" | "atlas">): CorrectionState {
  if (c.undoneAt) return c.replaced ? "replaced" : "undone";
  if (c.atlas) return c.atlas.status;
  return c.sentAt ? "sent" : "saved";
}

/** Pure. Still the person's answer: not undone, and not declined by Atlas. */
export const inForce = (c: Pick<Correction, "undoneAt" | "atlas">): boolean => !c.undoneAt && c.atlas?.status !== "declined";

/** Pure. Changes what a page shows. "Something else" and a record to add change nothing until Atlas acts. */
export const showsAtOnce = (c: Pick<Correction, "undoneAt" | "atlas" | "field" | "key">): boolean => inForce(c) && c.key != null && c.field !== "other" && c.field !== "add";

// ---------------------------------------------------------------------------
// The answers a field takes
// ---------------------------------------------------------------------------

export type Choice = { value: string; /** As the form asks it, in the person's own voice. */ word: string; /** As it is said beside a record, where that differs. */ plain?: string };

/** A person's place on a paper, as Atlas keeps it, in plain words. */
export const PAPER_PARTS: readonly Choice[] = [
  { value: "first", word: "First author" },
  { value: "last", word: "Senior author (named last)" },
  { value: "sole", word: "Only author" },
  { value: "middle", word: "Co-author" },
  { value: "consortium", word: "Named as part of a study group" },
];
/** A person's part in an award. The first three are Atlas's own words for it. */
export const GRANT_PARTS: readonly Choice[] = [
  { value: "Contact PI", word: "I lead it", plain: "Lead investigator" },
  { value: "PI (not contact)", word: "I am one of several leaders", plain: "One of several lead investigators" },
  { value: "Component Contact PI", word: "I lead one part of it", plain: "Leads one part" },
  { value: "Not a lead", word: "I am on it, and do not lead it", plain: "On the award, not a lead" },
];
export const COUNTED_AS: readonly Choice[] = [
  { value: "own", word: "It pays for my own research", plain: "Their own research" },
  { value: "shared", word: "It is a shared program, such as a center or a training program", plain: "A shared program" },
];
/** Where a study stands, in the registry's own values. */
export const TRIAL_STATUSES: readonly Choice[] = [
  { value: "NOT_YET_RECRUITING", word: "Not yet recruiting" },
  { value: "RECRUITING", word: "Recruiting" },
  { value: "ENROLLING_BY_INVITATION", word: "Enrolling by invitation" },
  { value: "ACTIVE_NOT_RECRUITING", word: "Running, not recruiting" },
  { value: "SUSPENDED", word: "Paused" },
  { value: "COMPLETED", word: "Finished" },
  { value: "TERMINATED", word: "Stopped early" },
  { value: "WITHDRAWN", word: "Withdrawn before it began" },
];
export const TRIAL_PARTS: readonly Choice[] = [
  { value: "Leads the study", word: "I lead the study", plain: "Leads the study" },
  { value: "Leads it at one site", word: "I lead it at one site", plain: "Leads it at one site" },
  { value: "On the study team", word: "I am on the study team", plain: "On the study team" },
];

/** The stored value for "it is not mine", and for the record as the source has it. */
export const NOT_MINE = "not_mine";
export const MINE = "mine";

const FIELD_WORD: Record<CorrectionField, string> = {
  not_mine: "It is not mine",
  part: "My part",
  theme: "The theme",
  end_date: "The end date",
  counted_as: "How it is counted",
  status: "Where it stands",
  other: "Something else",
  add: "Add one",
};
/** Pure. A field as the page names it. */
export const fieldWord = (field: CorrectionField): string => FIELD_WORD[field];

const KIND_WORD: Record<RecordKind, string> = { paper: "paper", grant: "grant", trial: "study" };
export const kindWord = (kind: RecordKind): string => KIND_WORD[kind];

/** Who the source of each kind of record is, as the page names it beside the person's own answer. */
const SOURCE_WORD: Record<RecordKind, string> = { paper: "Atlas says", grant: "NIH says", trial: "ClinicalTrials.gov says" };
export const sourceWord = (kind: RecordKind): string => SOURCE_WORD[kind];
/** Pure. Who says a field's value. How an award is counted is not NIH's word: Prospera works it out from the award's type. */
export const sourceLabel = (kind: RecordKind, field: CorrectionField): string => (field === "counted_as" ? "By the award’s type" : SOURCE_WORD[kind]);

/** Pure. The fixed answers a field of a kind takes, or null where it takes a date, a note, or nothing. The themes are the person's own. */
export function choicesOf(kind: RecordKind, field: CorrectionField, themes: readonly string[] = []): readonly Choice[] | null {
  if (field === "part") return kind === "paper" ? PAPER_PARTS : kind === "grant" ? GRANT_PARTS : TRIAL_PARTS;
  if (field === "theme") return kind === "paper" ? themes.map((t) => ({ value: t, word: t })) : null;
  if (field === "counted_as") return kind === "grant" ? COUNTED_AS : null;
  if (field === "status") return kind === "trial" ? TRIAL_STATUSES : null;
  return null;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Pure. "May 31, 2027". */
export const dayWord = (iso: string): string => `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;

/** Pure. A real day of the calendar, written YYYY-MM-DD. */
export function isDay(value: string): boolean {
  if (!ISO_DAY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Pure. A stored value in plain words, as it is shown beside a record. `own` is true on the person's own page, where an award "pays for your own research". */
export function valueWord(kind: RecordKind, field: CorrectionField, value: string | null, own = false): string {
  if (value == null || value === "") return "Not on record";
  if (field === "not_mine") return value === NOT_MINE ? (own ? "Not yours" : "Not theirs") : own ? "Counted as yours" : "Counted as theirs";
  if (field === "end_date") return isDay(value) ? dayWord(value) : value;
  if (field === "counted_as") return value === "shared" ? "A shared program" : own ? "Your own research" : "Their own research";
  const known = choicesOf(kind, field)?.find((c) => c.value === value);
  return known ? (known.plain ?? known.word) : value;
}

/** What a change affects, said before the person saves (spec section 12). */
const AFFECTS: Record<RecordKind, Partial<Record<CorrectionField, string>>> = {
  paper: {
    not_mine: "This paper stops being counted as yours: in your paper counts, your themes and the drawing of your work.",
    part: "Whether this paper counts as one you led.",
    theme: "Which theme this paper is counted under, and how large each of your themes is.",
  },
  grant: {
    end_date: "Your funding dates move, and so does the advice about when to renew. The date NIH lists stays on file beside yours.",
    part: "How your part in this award is described.",
    counted_as: "Whether this award counts toward the date your own funding ends. A shared program is named beside that date and not counted in it.",
    not_mine: "This award stops being counted as yours, and your funding dates are worked out without it.",
  },
  trial: {
    status: "Whether this study is shown as still running.",
    part: "How your part in this study is described.",
    not_mine: "This study stops being listed as yours.",
  },
};
export const AFFECTS_LATER = "Nothing on your page changes until someone on the Atlas team has looked at it.";
/** Said under every form: a correction never reaches matching by itself. */
export const MATCHING_WAITS = "The notices suggested for you do not change until Atlas accepts it.";

/** Pure. What saving this field changes. */
export const affects = (kind: RecordKind, field: CorrectionField): string => AFFECTS[kind][field] ?? AFFECTS_LATER;

// ---------------------------------------------------------------------------
// The source's value, and the person's
// ---------------------------------------------------------------------------

type Target = { kind: "paper"; row: ResearchPaper } | { kind: "grant"; row: GrantRow } | { kind: "trial"; row: TrialRow };

/** Pure. One record of a person's, by its key. */
export function findRecord(record: Pick<ResearchRecord, "papers" | "grants" | "trials">, kind: RecordKind, key: string): Target | null {
  if (kind === "paper") {
    const row = record.papers.find((p) => p.pmid === key);
    return row ? { kind, row } : null;
  }
  if (kind === "grant") {
    const row = (record.grants ?? []).find((g) => g.key === key);
    return row ? { kind, row } : null;
  }
  const row = (record.trials ?? []).find((t) => t.nct === key);
  return row ? { kind, row } : null;
}

const paperPartOf = (role: string): string => PAPER_PARTS.find((c) => roleWord(c.value) === role)?.value ?? role;
const statusOf = (status: string | null): string | null => (status ? status.trim().toUpperCase().replace(/[\s-]+/g, "_") : null);

/** Pure. What a record says for one field. Null where it says nothing, or the field is not one a value is kept for. */
export function valueOf(target: Target, field: CorrectionField, themes: ReadonlyArray<{ name: string }>): string | null {
  if (field === "not_mine") return MINE;
  if (target.kind === "paper") {
    if (field === "part") return paperPartOf(target.row.role);
    if (field === "theme") return themes[target.row.k]?.name ?? null;
    return null;
  }
  if (target.kind === "grant") {
    if (field === "end_date") return target.row.end && isDay(target.row.end.slice(0, 10)) ? target.row.end.slice(0, 10) : null;
    if (field === "part") return target.row.roles.length ? target.row.roles.join(", ") : null;
    if (field === "counted_as") return sharedAward(target.row) ? "shared" : "own";
    return null;
  }
  if (field === "status") return statusOf(target.row.status);
  if (field === "part") return target.row.role;
  return null;
}

/** Pure. A record's title, as a correction keeps it. */
export const labelOf = (target: Target): string => target.row.title.replace(/\s+/g, " ").trim().slice(0, 400) || (target.kind === "paper" ? target.row.pmid : target.kind === "grant" ? target.row.key : target.row.nct);

// ---------------------------------------------------------------------------
// Laying corrections over the source's record
// ---------------------------------------------------------------------------

export type Applied = {
  id: string;
  kind: RecordKind;
  key: string;
  label: string;
  field: CorrectionField;
  /** "Corrected by Maya, Dec 28". */
  mark: string;
  /** "The end date: May 31, 2028. NIH says May 31, 2027." */
  line: string;
};

/** Pure. "Corrected by Maya, Dec 28", or "Your change, Dec 28" on the person's own page. */
export function markOf(c: Pick<Correction, "createdAt">, who: string | null, today: string): string {
  const on = shortDate(c.createdAt.slice(0, 10), today);
  return who ? `Corrected by ${who}, ${on}` : `Your change, ${on}`;
}

const cap = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/**
 * Pure. The record with the person's corrections laid over it, and each one
 * that was. `who` is the person's first name on an office's profile, and
 * null on the person's own page.
 *
 * A correction is laid over only while it still says something the source
 * does not: once the copy of Atlas holds the corrected value, it is simply
 * the record, and no mark is shown. A correction to a record the source no
 * longer holds is left out. "It is not mine" takes the record out, so
 * nothing is counted from it.
 */
export function applyCorrections(source: ResearchRecord, corrections: readonly Correction[], opts: { who: string | null; today: string }): { record: ResearchRecord; applied: Applied[] } {
  const live = corrections.filter(showsAtOnce).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (!live.length) return { record: source, applied: [] };

  const papers = source.papers.map((p) => ({ ...p }));
  const grants = source.grants ? source.grants.map((g) => ({ ...g })) : null;
  const trials = source.trials ? source.trials.map((t) => ({ ...t })) : null;
  const working = { papers, grants, trials };
  const gone = new Set<string>();
  const applied: Applied[] = [];

  for (const c of live) {
    const key = c.key!;
    const original = findRecord(source, c.kind, key);
    const target = findRecord(working, c.kind, key);
    if (!original || !target || c.newValue == null) continue;
    const said = valueOf(original, c.field, source.themes);
    // The copy already says what the person said: it is the record now.
    if (c.field !== "not_mine" && said === c.newValue) continue;
    const mark = markOf(c, opts.who, opts.today);
    let done = false;

    if (c.field === "not_mine") {
      if (c.newValue !== NOT_MINE) continue;
      gone.add(`${c.kind}:${key}`);
      done = true;
    } else if (target.kind === "paper") {
      if (c.field === "part" && PAPER_PARTS.some((x) => x.value === c.newValue)) {
        target.row.role = roleWord(c.newValue);
        target.row.led = ledRole(c.newValue);
        done = true;
      } else if (c.field === "theme") {
        const k = source.themes.findIndex((t) => t.name === c.newValue);
        if (k >= 0) {
          target.row.k = k;
          target.row.tags = [];
          done = true;
        }
      }
    } else if (target.kind === "grant") {
      if (c.field === "end_date" && isDay(c.newValue)) {
        target.row.end = c.newValue;
        target.row.status = c.newValue >= opts.today ? "active" : "ended";
        done = true;
      } else if (c.field === "part") {
        target.row.roles = [c.newValue];
        done = true;
      } else if (c.field === "counted_as" && (c.newValue === "own" || c.newValue === "shared")) {
        target.row.counted = c.newValue;
        done = true;
      }
    } else if (c.field === "status" && TRIAL_STATUSES.some((x) => x.value === c.newValue)) {
      target.row.status = c.newValue;
      done = true;
    } else if (c.field === "part") {
      target.row.role = c.newValue;
      done = true;
    }
    if (!done) continue;
    target.row.corrected = mark;
    const line =
      c.field === "not_mine"
        ? `${cap(kindWord(c.kind))} marked as not ${opts.who ? "theirs" : "yours"}.`
        : `${fieldWord(c.field).replace(/^My part$/, opts.who ? "Their part" : "Your part")}: ${valueWord(c.kind, c.field, c.newValue, !opts.who)}. ${sourceLabel(c.kind, c.field)}: ${valueWord(c.kind, c.field, said, !opts.who)}.`;
    applied.push({ id: c.id, kind: c.kind, key, label: c.label, field: c.field, mark, line });
  }

  if (!applied.length) return { record: source, applied: [] };
  return {
    record: {
      ...source,
      papers: papers.filter((p) => !gone.has(`paper:${p.pmid}`)),
      grants: grants ? grants.filter((g) => !gone.has(`grant:${g.key}`)) : null,
      trials: trials ? trials.filter((t) => !gone.has(`trial:${t.nct}`)) : null,
    },
    applied,
  };
}

// ---------------------------------------------------------------------------
// Checking a correction before it is kept
// ---------------------------------------------------------------------------

export type Asked = { kind: RecordKind; key: string | null; field: CorrectionField; value: string | null; note: string | null };

export type Checked =
  | { ok: true; row: { kind: RecordKind; key: string | null; label: string; field: CorrectionField; oldValue: string | null; newValue: string | null; note: string | null }; replaces: string[] }
  | { ok: false; error: string };

export const SAME_VALUE = "That is what your record already says, so nothing was changed.";
export const BACK_TO_SOURCE = "That is what the source says. To go back to it, undo your change under “Your changes”.";
export const NOT_YOUR_RECORD = "That record is not on your list. Nothing was saved.";
export const TOO_MANY = "That is a lot of changes for one day. Please write to the office that sent you the link, and they will help with the rest.";

const clean = (s: string | null | undefined, max: number): string | null => {
  const t = (s ?? "").replace(/\s+/g, " ").trim().slice(0, max).trim();
  return t ? t : null;
};

/**
 * Pure. Whether a correction can be kept, and the row to keep. `source` is
 * the server's own copy of the person's record and `have` their corrections
 * so far: the old value and the title are read from them, and the request
 * gives only which record, which field and the answer.
 */
export function checkCorrection(asked: Asked, input: { source: ResearchRecord; have: readonly Correction[]; now: string }): Checked {
  const { source, have } = input;
  const today = input.now.slice(0, 10);
  if (have.filter((c) => c.createdAt.slice(0, 10) === today).length >= MAX_A_DAY || have.filter(inForce).length >= MAX_IN_FORCE) return { ok: false, error: TOO_MANY };
  const note = clean(asked.note, NOTE_MAX);

  if (asked.field === "add") {
    const what = clean(asked.value, ADD_MAX);
    if (asked.key != null) return { ok: false, error: NOT_YOUR_RECORD };
    if (!what) return { ok: false, error: `Say which ${kindWord(asked.kind)} is missing.` };
    if (asked.kind === "trial" && !/^NCT\d{8}$/i.test(what)) return { ok: false, error: "A ClinicalTrials.gov number looks like NCT followed by eight digits." };
    const value = asked.kind === "trial" ? what.toUpperCase() : what;
    if (have.some((c) => inForce(c) && c.field === "add" && c.kind === asked.kind && (c.newValue ?? "").toLowerCase() === value.toLowerCase())) return { ok: false, error: "You have already asked for that one to be added." };
    if (asked.kind === "trial" && (source.trials ?? []).some((t) => t.nct.toUpperCase() === value)) return { ok: false, error: "That study is already on your list." };
    if (asked.kind === "paper" && /^\d{4,9}$/.test(value) && source.papers.some((p) => p.pmid === value)) return { ok: false, error: "That paper is already on your list." };
    return { ok: true, row: { kind: asked.kind, key: null, label: value.slice(0, 400), field: "add", oldValue: null, newValue: value, note }, replaces: [] };
  }

  if (!asked.key || !FIELDS_OF[asked.kind].includes(asked.field)) return { ok: false, error: NOT_YOUR_RECORD };
  const original = findRecord(source, asked.kind, asked.key);
  if (!original) return { ok: false, error: NOT_YOUR_RECORD };
  const label = labelOf(original);
  const earlier = have.filter((c) => inForce(c) && c.kind === asked.kind && c.key === asked.key && c.field === asked.field).map((c) => c.id);

  if (asked.field === "other") {
    if (!note) return { ok: false, error: "Say what is wrong, in a sentence or two." };
    return { ok: true, row: { kind: asked.kind, key: asked.key, label, field: "other", oldValue: null, newValue: null, note }, replaces: [] };
  }

  // What the record says now, with the person's own corrections so far laid over it.
  const now = applyCorrections(source, have, { who: null, today });
  const current = findRecord(now.record, asked.kind, asked.key);
  const said = valueOf(original, asked.field, source.themes);

  if (asked.field === "not_mine") {
    if (!current) return { ok: false, error: "You have already said this one is not yours." };
    return { ok: true, row: { kind: asked.kind, key: asked.key, label, field: "not_mine", oldValue: MINE, newValue: NOT_MINE, note }, replaces: earlier };
  }
  if (!current) return { ok: false, error: "You have said this one is not yours. Undo that first to change anything else about it." };

  const value = (asked.value ?? "").trim();
  if (asked.field === "end_date") {
    if (!isDay(value)) return { ok: false, error: "Give the end date as a day, a month and a year." };
    const year = Number(value.slice(0, 4));
    if (year < 1980 || year > Number(today.slice(0, 4)) + 15) return { ok: false, error: "That year does not look right for an end date." };
  } else {
    const choices = choicesOf(asked.kind, asked.field, source.themes.map((t) => t.name));
    if (!choices || !choices.some((c) => c.value === value)) return { ok: false, error: "Choose one of the answers offered." };
  }
  if (valueOf(current, asked.field, source.themes) === value) return { ok: false, error: SAME_VALUE };
  // Going back to what the source says is an undo, not a second correction.
  if (said === value) return { ok: false, error: BACK_TO_SOURCE };
  return { ok: true, row: { kind: asked.kind, key: asked.key, label, field: asked.field, oldValue: said, newValue: value, note }, replaces: earlier };
}
