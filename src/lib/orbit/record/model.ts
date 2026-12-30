/**
 * The investigator's "Your record" page (profile spec, section 12): their
 * papers, grants and studies as Prospera holds them, what can be corrected
 * on each, and the changes they have made so far.
 *
 * Pure: no database, no network. The page is written in the second person
 * throughout. Nothing here describes the person: every line is a record, a
 * value on it, or where a change stands.
 */
import { shortDate } from "@/lib/orbit/dates";
import { sharedAward } from "@/lib/orbit/people/award-kind";
import { trialStatusWord } from "@/lib/orbit/people/funding";
import { ACTIVE_TRIAL, type ResearchRecord } from "@/lib/orbit/people/research";
import { affects, AFFECTS_LATER, applyCorrections, choicesOf, correctionState, dayWord, fieldWord, FIELDS_OF, findRecord, inForce, isDay, kindWord, MATCHING_WAITS, NOT_MINE, PAPER_PARTS, RECORD_KINDS, showsAtOnce, sourceLabel, sourceWord, valueOf, valueWord, type Choice, type Correction, type CorrectionField, type CorrectionState, type RecordKind } from "@/lib/orbit/record/rules";

export type RecordFacts = {
  name: string;
  office: string;
  today: string;
  /** "ready": Atlas holds the person. Otherwise there is no record to correct. */
  state: "ready" | "not_in_atlas" | "unavailable";
  record: ResearchRecord | null;
  /** Null where corrections cannot be kept on this database yet. */
  corrections: readonly Correction[] | null;
  /** Whether corrections are sent on to Atlas. */
  sendOn: boolean;
};

export type RecordRow = {
  kind: RecordKind;
  key: string;
  title: string;
  /** "Diabetes care, 2005", "R01XX900001. Counted as your own research". */
  meta: string | null;
  /** The original, at its source. */
  href: string | null;
  /** The two facts shown beside the title: "You lead it" and "Ends March 31, 2027". */
  facts: [string, string];
  /** True when the second fact is a date still ahead. */
  ahead: boolean;
  /** "Your change, Dec 28". Null where nothing on it is changed. */
  mark: string | null;
  /** The person said it is not theirs. It stays listed here, so that it can be undone. */
  notMine: boolean;
  /** What the record says now for each field, with the person's changes: the stored value, so a form can start from it. */
  now: Partial<Record<CorrectionField, string | null>>;
  /** What the source says for each field, in words: "August 31, 2027". */
  source: Partial<Record<CorrectionField, string>>;
};

/** One thing that can be wrong with a kind of record, and how the form asks for the right answer. */
export type RecordForm = {
  field: CorrectionField;
  /** "The end date". */
  word: string;
  /** "choice": one of `choices`. "date": a day. "note": a sentence or two. "confirm": nothing more to say. */
  input: "choice" | "date" | "note" | "confirm";
  choices: Choice[];
  /** What saving it changes, said before the person saves. */
  affects: string;
  /** Who says the value the record holds now: "NIH says". */
  source: string;
};

export type RecordChange = {
  id: string;
  /** The kind of record it is on, so that each section lists its own. */
  kind: RecordKind;
  /** "The end date of “Regulatory T cells and beta cell survival”". */
  what: string;
  /** "May 31, 2028. NIH said May 31, 2027." Null where there is no value to show. */
  values: string | null;
  note: string | null;
  when: string;
  state: CorrectionState;
  stateLine: string;
  canUndo: boolean;
};

export type RecordList = { heading: string; line: string; rows: RecordRow[]; addWord: string; addLabel: string; addHint: string };

export type RecordPage = {
  name: string;
  heading: string;
  lead: string;
  /** Who sees a change, said before anything is saved. */
  who: string;
  steps: Array<{ head: string; text: string }>;
  /** Said in place of the lists where there is no record to correct. */
  none: string | null;
  /** Said where the record shows and changes cannot be kept. */
  cannotKeep: string | null;
  saveWord: string;
  forms: Record<RecordKind, RecordForm[]>;
  /** Said under every form: matching waits for Atlas. */
  waits: string;
  /** Said where a change shows nothing until Atlas acts: a note, or a record to add. */
  later: string;
  papers: RecordList;
  grants: RecordList;
  trials: RecordList;
  changes: RecordChange[];
};

const count = (n: number, one: string, many: string): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const day = (iso: string | null): string | null => (iso && isDay(iso.slice(0, 10)) ? iso.slice(0, 10) : null);

const GRANT_PART_YOU: Record<string, string> = { "Contact PI": "You lead it", "PI (not contact)": "You are one of several leaders", "Component Contact PI": "You lead one part of it", "Not a lead": "You are on it, and do not lead it" };
const TRIAL_PART_YOU: Record<string, string> = { "Leads the study": "You lead the study", "Leads it at one site": "You lead it at one site", "On the study team": "You are on the study team" };
const paperPartWord = (role: string): string => PAPER_PARTS.find((c) => c.value === role)?.word ?? role;

const STATE_LINE = (c: Correction, sendOn: boolean): string => {
  const state = correctionState(c);
  const reason = c.atlas?.reason?.trim();
  switch (state) {
    case "saved":
      return sendOn ? "Saved. It is waiting to go to the Atlas team." : "Saved here. It has not gone to the Atlas team yet, because sending is not switched on.";
    case "sent":
      return "Sent to the Atlas team. Nobody there has looked at it yet.";
    case "asked":
      return reason ? `The Atlas team has a question: ${reason}` : "The Atlas team has a question about this one.";
    case "accepted":
      return "Accepted by the Atlas team. It becomes part of your record when Prospera next copies Atlas.";
    case "declined":
      return `Declined by the Atlas team${reason ? `: ${reason}` : "."} Your page shows the source’s value again.`;
    case "replaced":
      return "Replaced by a later change of yours.";
    default:
      return "Undone. Your page shows the source’s value again.";
  }
};

/** Pure. */
export function buildRecordPage(input: RecordFacts): RecordPage {
  const { today } = input;
  const corrections = input.corrections ?? [];
  const source = input.record;
  const laid = source ? applyCorrections(source, corrections, { who: null, today }) : null;
  const themes = source ? source.themes.map((t) => t.name) : [];

  const live = corrections.filter(showsAtOnce);
  const markFor = (kind: RecordKind, key: string): { mark: string | null; notMine: boolean } => {
    const mine = live.filter((c) => c.kind === kind && c.key === key);
    const applied = laid?.applied.filter((a) => a.kind === kind && a.key === key) ?? [];
    return { mark: applied.length ? applied[applied.length - 1]!.mark : null, notMine: mine.some((c) => c.field === "not_mine" && c.newValue === NOT_MINE) && applied.some((a) => a.field === "not_mine") };
  };
  /** A record as it stands with the person's changes; the source's where they said it is not theirs. */
  const values = (kind: RecordKind, key: string, fields: readonly CorrectionField[]) => {
    const original = findRecord(source!, kind, key)!;
    const current = findRecord(laid!.record, kind, key) ?? original;
    const now: RecordRow["now"] = {};
    const said: RecordRow["source"] = {};
    for (const f of fields) {
      now[f] = valueOf(current, f, source!.themes);
      said[f] = valueWord(kind, f, valueOf(original, f, source!.themes), true);
    }
    return { current, now, said };
  };

  const papers: RecordRow[] = source
    ? [...source.papers]
        .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.title.localeCompare(b.title))
        .map((p) => {
          const v = values("paper", p.pmid, ["part", "theme"]);
          return {
            kind: "paper" as const,
            key: p.pmid,
            title: p.title,
            meta: [p.journal, p.year].filter(Boolean).join(", ") || null,
            href: /^\d+$/.test(p.pmid) ? `https://pubmed.ncbi.nlm.nih.gov/${p.pmid}/` : null,
            facts: [v.now.part ? paperPartWord(v.now.part) : "Part not on record", v.now.theme ?? "Not in a theme"] as [string, string],
            ahead: false,
            ...markFor("paper", p.pmid),
            now: v.now,
            source: v.said,
          };
        })
    : [];

  const grants: RecordRow[] = source?.grants
    ? source.grants
        .map((g) => {
          const v = values("grant", g.key, ["end_date", "part", "counted_as"]);
          const end = v.now.end_date ?? null;
          const current = v.current.kind === "grant" ? v.current.row : g;
          const running = end ? end >= today : current.status === "active";
          const part = v.now.part ?? null;
          return {
            row: {
              kind: "grant" as const,
              key: g.key,
              title: g.title,
              meta: `${g.number ? `${g.number}. ` : ""}${sharedAward(current) ? "Counted as a shared program" : "Counted as your own research"}`,
              href: g.href && /^https:\/\//i.test(g.href) ? g.href : null,
              facts: [part ? (GRANT_PART_YOU[part] ?? part) : "Your part is not on record", end ? `${end >= today ? "Ends" : "Ended"} ${dayWord(end)}` : running ? "Running, with no end date on record" : "No end date on record"] as [string, string],
              ahead: Boolean(end && end >= today),
              ...markFor("grant", g.key),
              now: v.now,
              source: v.said,
            },
            running,
            end: end ?? "",
          };
        })
        // Still running first, the one that ends soonest at the top; then the ended ones, the latest first.
        .sort((a, b) => Number(b.running) - Number(a.running) || (a.running ? (a.end || "9999").localeCompare(b.end || "9999") : b.end.localeCompare(a.end)) || a.row.title.localeCompare(b.row.title))
        .map((x) => x.row)
    : [];

  const trials: RecordRow[] = source?.trials
    ? source.trials
        .map((t) => {
          const v = values("trial", t.nct, ["status", "part"]);
          const status = v.now.status ?? null;
          const part = v.now.part ?? null;
          return {
            row: {
              kind: "trial" as const,
              key: t.nct,
              title: t.title,
              meta: [t.nct, t.sponsor].filter(Boolean).join(". ") || null,
              href: /^NCT\d+$/i.test(t.nct) ? `https://clinicaltrials.gov/study/${t.nct}` : null,
              facts: [part ? (TRIAL_PART_YOU[part] ?? part) : "Your part is not on record", trialStatusWord(status)] as [string, string],
              ahead: Boolean(status && ACTIVE_TRIAL.has(status)),
              ...markFor("trial", t.nct),
              now: v.now,
              source: v.said,
            },
            running: Boolean(status && ACTIVE_TRIAL.has(status)),
            end: day(t.end) ?? "",
          };
        })
        .sort((a, b) => Number(b.running) - Number(a.running) || b.end.localeCompare(a.end) || a.row.title.localeCompare(b.row.title))
        .map((x) => x.row)
    : [];

  const changes: RecordChange[] = corrections.map((c) => {
    const said = c.field === "other" || c.field === "add" || c.field === "not_mine" ? null : `${valueWord(c.kind, c.field, c.newValue, true)}. ${c.field === "counted_as" ? sourceLabel(c.kind, c.field) : `${sourceWord(c.kind).replace(/ says$/, "")} said`}: ${valueWord(c.kind, c.field, c.oldValue, true)}.`;
    return {
      id: c.id,
      kind: c.kind,
      what: c.field === "add" ? `Asked to add a ${kindWord(c.kind)}: ${c.newValue ?? c.label}` : c.field === "other" ? `A note about “${c.label}”` : c.field === "not_mine" ? `“${c.label}” is not yours` : `${fieldWord(c.field).replace(/^My part$/, "Your part")} in “${c.label}”`.replace(/^The (end date|theme) in /, "The $1 of ").replace(/^(Where it stands|How it is counted) in “(.*)”$/, (_m, a: string, b: string) => `${a === "Where it stands" ? "Where “" + b + "” stands" : "How “" + b + "” is counted"}`),
      values: said,
      note: c.note,
      when: shortDate(c.createdAt.slice(0, 10), today),
      state: correctionState(c),
      stateLine: STATE_LINE(c, input.sendOn),
      canUndo: inForce(c),
    };
  });

  const none = input.state === "unavailable" ? "Your record could not be read just now. Please try again in a little while." : input.state === "not_in_atlas" || !source ? "Atlas does not hold a record for you yet, so there is nothing to correct here. The office that sent you this link can ask for you to be added." : null;

  return {
    name: input.name,
    heading: "Is your record right?",
    lead: "Everything Prospera says about you rests on this list. If something is wrong or missing, fix it here.",
    who: `Who sees a change you make: ${input.office}, the office that sent you this link, and the Atlas team, who keep the shared record Prospera reads from. Nobody else.`,
    steps: [
      { head: "You fix it", text: `It changes on this page at once, marked as your change. ${input.office} sees it marked the same way.` },
      input.sendOn ? { head: "It goes to Atlas", text: "Atlas is the shared record Prospera reads from. Your answer is kept there beside the original." } : { head: "It waits to go to Atlas", text: "Atlas is the shared record Prospera reads from. Sending is not switched on yet, so your change is kept here until it is." },
      { head: "A person looks it over", text: "Someone on the Atlas team reads each change, and accepts it, declines it with a reason, or asks about it. There is no set time for this." },
      { head: "Your suggestions follow", text: "Once Atlas accepts a change, the notices suggested for you are read against the corrected record. Until then they do not change." },
    ],
    none,
    cannotKeep: none == null && input.corrections == null ? "Changes cannot be saved just now. Your record is shown as Prospera holds it." : null,
    saveWord: input.sendOn ? "Save and send to Atlas" : "Save",
    forms: Object.fromEntries(
      RECORD_KINDS.map((k) => [
        k,
        FIELDS_OF[k].map((f): RecordForm => {
          // Only the words the person is asked in: the plain words beside a record are for an office's profile.
          const choices = (choicesOf(k, f, themes) ?? []).map((c) => ({ value: c.value, word: c.word }));
          return { field: f, word: fieldWord(f), input: f === "end_date" ? "date" : f === "other" ? "note" : f === "not_mine" ? "confirm" : "choice", choices, affects: affects(k, f), source: sourceLabel(k, f) };
        }).filter((f) => f.input !== "choice" || f.choices.length > 1),
      ]),
    ) as Record<RecordKind, RecordForm[]>,
    waits: MATCHING_WAITS,
    later: AFFECTS_LATER,
    papers: {
      heading: "Papers we count as yours",
      line: source ? (papers.length ? `${count(papers.length, "paper", "papers")}, newest first.` : "No papers are on your record.") : "",
      rows: papers,
      addWord: "Add a paper",
      addLabel: "Which paper is missing?",
      addHint: "Its PubMed number, its DOI or its title.",
    },
    grants: {
      heading: "Your NIH awards",
      line: source?.grants == null ? "Your NIH awards are not loaded yet. That is not the same as having none." : grants.length ? "The ones still running come first, the one that ends soonest at the top. If you have an extension that NIH does not show yet, change the end date here." : "No NIH awards are on your record.",
      rows: grants,
      addWord: "Add a grant",
      addLabel: "Which grant is missing?",
      addHint: "The funder and the title. Any funder, not only NIH.",
    },
    trials: {
      heading: "Your studies",
      line: source?.trials == null ? "Your studies are not loaded yet. That is not the same as having none." : trials.length ? "From ClinicalTrials.gov. The ones still running come first." : "No studies are on your record.",
      rows: trials,
      addWord: "Add a study",
      addLabel: "Which study is missing?",
      addHint: "Its ClinicalTrials.gov number, which looks like NCT followed by eight digits.",
    },
    changes,
  };
}
