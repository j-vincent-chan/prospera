/**
 * What is typed into a notice's editor and not saved yet. Pure, and types
 * only from the model, so the browser takes it whole.
 *
 * A draft holds only what differs from the record: a field nobody touched is
 * absent and follows the server. So a page read again under an open editor
 * loses nothing that was typed, and shows whatever else has changed.
 */
import { countOf, shortDate } from "@/lib/orbit/dates";
import type { MorningNotice } from "@/lib/orbit/morning/model";
import { reminderCutoff, reminderError, type ReminderCutoff } from "@/lib/orbit/morning/words";
import { reportedDueError, type CampusStep, type CheckState } from "@/lib/orbit/opportunity/campus";

/** What a person can say the campus program answered. A date, or that there is none, belongs to `open`. */
export type Reply = "unchecked" | "asked" | "open" | "passed" | "selected" | "not_limited";

export const REPLY_WORD: Record<Reply, string> = {
  unchecked: "Not checked",
  asked: "Waiting for the program",
  open: "Open to UCSF teams",
  passed: "Closed to new teams",
  selected: "Team already selected",
  not_limited: "Not a limited submission",
};

/** The common next steps on a limited call, offered as one press each. */
export const SUGGESTED_ACTIONS = ["Check whether UCSF teams can still apply", "Confirm the internal deadline with the program"] as const;

export type MorningDraft = {
  reply?: Reply;
  due?: string;
  noSeparate?: boolean;
  remindOn?: string;
  note?: string;
  /** Changes to actions already on the list, by id. */
  edits: Record<string, { label?: string; done?: boolean; removed?: true }>;
  /** Actions added here and not saved yet. */
  added: Array<{ key: string; label: string }>;
  /** Typed into the new-action field and not added yet. Save keeps it. */
  add: string;
};

export const EMPTY_DRAFT: MorningDraft = { edits: {}, added: [], add: "" };

const REPLY_OF: Record<CampusStep, Reply> = { not_asked: "unchecked", asked: "asked", open: "open", known: "open", none: "open", passed: "passed", selected: "selected" };

export type DraftAction = { id: string | null; key: string; label: string; done: boolean; question: string | null };

/** The editor's fields as they now read: the record, with the draft over it. */
export type MorningFields = { reply: Reply | null; due: string; noSeparate: boolean; remindOn: string; note: string; actions: DraftAction[] };

/** Pure. The record as the editor opens on it. */
const savedOf = (n: MorningNotice): Omit<MorningFields, "actions"> => ({
  reply: n.campus && !n.campus.published ? REPLY_OF[n.campus.step] : null,
  due: n.campus?.step === "known" ? (n.dates.internal?.iso ?? "") : "",
  noSeparate: n.campus?.step === "none",
  remindOn: n.dates.reminder.iso ?? "",
  note: n.note ?? "",
});

export function fieldsOf(n: MorningNotice, d: MorningDraft): MorningFields {
  const saved = savedOf(n);
  return {
    reply: saved.reply == null ? null : (d.reply ?? saved.reply),
    due: d.due ?? saved.due,
    noSeparate: d.noSeparate ?? saved.noSeparate,
    remindOn: d.remindOn ?? saved.remindOn,
    note: d.note ?? saved.note,
    actions: [
      ...n.actions.filter((a) => !d.edits[a.id]?.removed).map((a) => ({ id: a.id, key: a.id, label: d.edits[a.id]?.label ?? a.label, done: d.edits[a.id]?.done ?? a.done, question: a.question?.text ?? null })),
      ...d.added.map((a) => ({ id: null, key: a.key, label: a.label, done: false, question: null })),
    ],
  };
}

/** Pure. A reply that takes the call out of Today, and any reminder with it. */
export const leavesToday = (reply: Reply | null): boolean => reply === "passed" || reply === "selected";

export type ActionStep = { do: "add"; label: string; key: string | null } | { do: "edit"; id: string; label: string } | { do: "check" | "reopen" | "remove"; id: string };

export type MorningPlan = {
  /** `clear` puts the call back to "Not checked". */
  reply: { do: "clear" } | { do: "record"; state: CheckState; reportedDue: string | null } | null;
  /** A field left out stays as it is. */
  record: { note?: string; remindOn?: string | null } | null;
  actions: ActionStep[];
  /** What the save will have done, in the order it is done. */
  said: string[];
};

/** Pure. What saving this draft writes: only what changed. */
export function planOf(n: MorningNotice, d: MorningDraft, today: string): MorningPlan {
  const saved = savedOf(n);
  const f = fieldsOf(n, d);
  const said: string[] = [];
  const day = (iso: string) => shortDate(iso, today);

  let reply: MorningPlan["reply"] = null;
  if (f.reply != null) {
    const due = f.reply === "open" && !f.noSeparate ? f.due : "";
    const none = f.reply === "open" && f.noSeparate;
    const was = { reply: saved.reply, due: saved.due, none: saved.noSeparate };
    if (f.reply !== was.reply || due !== was.due || none !== was.none) {
      reply = f.reply === "unchecked" ? { do: "clear" } : { do: "record", state: f.reply === "open" ? (none ? "none" : due ? "known" : "open") : f.reply, reportedDue: due || null };
      if (f.reply !== was.reply) said.push(`Reply recorded: ${REPLY_WORD[f.reply]}`);
      if (due !== was.due && due) said.push(`Internal deadline recorded: ${day(due)}`);
      else if (none && !was.none) said.push("Recorded that no separate deadline is planned");
      else if (f.reply === "open" && was.reply === "open") said.push("Internal deadline cleared");
    }
  }

  const record: NonNullable<MorningPlan["record"]> = {};
  const note = f.note.trim();
  if (note !== saved.note.trim()) {
    record.note = note;
    said.push(note ? "Note saved" : "Note cleared");
  }
  const remindOn = leavesToday(f.reply) ? "" : f.remindOn;
  if (remindOn !== saved.remindOn) {
    record.remindOn = remindOn || null;
    said.push(remindOn ? `Reminder set for ${day(remindOn)}` : "Reminder cleared");
  }

  const actions: ActionStep[] = [];
  for (const a of n.actions) {
    const e = d.edits[a.id];
    if (!e) continue;
    const label = e.label?.trim();
    // A line emptied out is a line taken away.
    if (e.removed || label === "") {
      actions.push({ do: "remove", id: a.id });
      continue;
    }
    if (label && label !== a.label) actions.push({ do: "edit", id: a.id, label });
    if (e.done !== undefined && e.done !== a.done) actions.push({ do: e.done ? "check" : "reopen", id: a.id });
  }
  for (const a of d.added) if (a.label.trim()) actions.push({ do: "add", label: a.label.trim(), key: a.key });
  if (d.add.trim()) actions.push({ do: "add", label: d.add.trim(), key: null });
  if (actions.length) said.push(actions.length === 1 ? { add: "Action added", edit: "Action changed", check: "Action done", reopen: "Action reopened", remove: "Action removed" }[actions[0]!.do] : `${countOf(actions.length, "change")} to your actions`);

  return { reply, record: Object.keys(record).length ? record : null, actions, said };
}

/** Pure. Something typed here would be lost. */
export function isDirty(n: MorningNotice, d: MorningDraft | undefined, today: string): boolean {
  if (!d) return false;
  const p = planOf(n, d, today);
  return Boolean(p.reply || p.record || p.actions.length);
}

/** Pure. The last day a reminder may fall on, given the deadline now typed. */
export function cutoffOf(n: MorningNotice, d: MorningDraft, today: string): ReminderCutoff | null {
  const f = fieldsOf(n, d);
  if (f.reply == null) return n.cutoff;
  return reminderCutoff({ internal: f.reply === "open" && !f.noSeparate ? f.due || null : null, routing: n.dates.routing.iso, sponsor: n.dates.sponsor.iso }, today);
}

/** Pure. Why this cannot be saved, or null. The actions check the same things again. */
export function draftError(n: MorningNotice, d: MorningDraft, today: string): string | null {
  const f = fieldsOf(n, d);
  const p = planOf(n, d, today);
  if (p.reply?.do === "record" && p.reply.state === "known") {
    const problem = reportedDueError(f.due, { today, sponsorDate: n.dates.sponsor.iso });
    if (problem) return problem.replace("use “It has already passed”", `choose “${REPLY_WORD.passed}”`);
  }
  if (leavesToday(f.reply) || !f.remindOn) return null;
  // A reminder that is already due may stay while something else is saved.
  if (p.record?.remindOn === undefined && f.remindOn <= today) return null;
  // One that was fine and is not any more is only this save's business when this save is what changed.
  if (p.record?.remindOn === undefined && !p.reply) return null;
  return reminderError(f.remindOn, [{ title: n.title, cutoff: cutoffOf(n, d, today) }], today);
}
