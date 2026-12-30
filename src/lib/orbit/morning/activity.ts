/**
 * Activity: one person's own record of what they did from Today. Pure: facts
 * in, page out. No Supabase, no fetch, no clock.
 *
 * Open actions first, then reminders, then the calls that left Today, then
 * what was recorded, newest first (docs/today-brief/DECISIONS.md, T5, T7, O7).
 *
 * The history has two sources. Lines settled from Today are kept as they were
 * said, for thirty days (`orbit_today_settled`). Notes, reminders, actions
 * and questions are read from the records themselves, so each is here once,
 * as it stands now. It is not a log of every change.
 *
 * A message that was sent is among the settled lines and says so. What this
 * page promises went to nobody is the person's own notes, actions, questions
 * and reminders.
 */
import { shortDate } from "@/lib/orbit/dates";
import { REPLY_WORD } from "@/lib/orbit/morning/draft";
import { CAMPUS_WORD, morningPlaceOf, morningReader, type MorningActionView, type MorningFacts, type MorningNotice } from "@/lib/orbit/morning/model";
import type { CampusCheck, CheckState } from "@/lib/orbit/opportunity/campus";
import { opportunityHref } from "@/lib/orbit/paths";
import { settledSince, type SettledRecord, type SettledUndo } from "@/lib/orbit/today-settled";

export type ActivityGroup = {
  id: string;
  /** "RFA-AI-28-005 · Open to UCSF teams · internal deadline Jan 8". */
  meta: string;
  /** Still open, and those checked off today, in the order they were added. */
  actions: MorningActionView[];
  /** Checked off before today. They are in the history. */
  earlier: number;
};
export type ActivityReminder = { id: string; day: string; state: "due" | "ahead" | "off"; said: string };
export type ActivityLeft = { id: string; said: string };

export type ActivityKind = "reply" | "reminder" | "mine" | "question" | "handled";
export type ActivityLine = {
  key: string;
  kind: ActivityKind;
  text: string;
  /** "Today", or "Dec 18". */
  when: string;
  /** The notice, where the line has one. `id` is null when its editor cannot be opened here. */
  notice: { id: string | null; title: string; href: string | null } | null;
  /** A settled line's own way back, with the line it closes. */
  undo: { line: string; undo: SettledUndo } | null;
};

export type ActivityPage = {
  /** Unfinished actions, on every notice. */
  open: number;
  groups: ActivityGroup[];
  reminders: ActivityReminder[];
  left: ActivityLeft[];
  history: ActivityLine[];
  /** Every notice named above whose editor can be opened. */
  notices: Record<string, MorningNotice>;
};

const isCampusLine = (s: SettledRecord): boolean => s.undo?.do === "campus" || (morningPlaceOf(s.rowId)?.rowId ?? s.rowId).startsWith("campus:");

const STATE_WORD: Record<CheckState, string> = { asked: REPLY_WORD.asked, open: REPLY_WORD.open, known: REPLY_WORD.open, none: CAMPUS_WORD.none, passed: REPLY_WORD.passed, selected: REPLY_WORD.selected, not_limited: REPLY_WORD.not_limited };

/** A settled line is written just after its reply, by another clock. */
const SAME_SAVE_MS = 60_000;

/** Pure. The Activity page from the person's own records. */
export function buildActivity(facts: MorningFacts, slug: string | null): ActivityPage {
  const { today: base } = facts;
  const { today } = base;
  const { dayOf, isToday, recordOf, actionsOf, isGone, reminderState, isLate, limitsOf, noticeOf } = morningReader(facts);
  const short = (iso: string) => shortDate(iso, today);
  const closed = (id: string) => base.notices.get(id)?.notice.bucket === "closed";

  const notices: Record<string, MorningNotice> = {};
  const noticeFor = (id: string): MorningNotice | null => {
    if (!base.notices.has(id)) return null;
    return (notices[id] ??= { ...noticeOf(id, [], null), href: opportunityHref(id, slug) });
  };

  // Open actions, by notice. The nearest date first, and checking one off moves nothing.
  const dateOf = (id: string) => {
    const entry = base.notices.get(id);
    return (entry && (limitsOf(entry).cutoff?.date ?? entry.notice.due)) || "9999-12-31";
  };
  const groups = Array.from(actionsOf).flatMap(([id, list]): ActivityGroup[] => {
    const n = noticeFor(id);
    const shown = new Set(list.filter((a) => !a.doneAt || isToday(a.doneAt)).map((a) => a.id));
    if (!n || !shown.size) return [];
    const internal = n.dates.internal;
    const reminder = n.dates.reminder;
    const meta = [n.number, closed(id) ? "No longer takes applications" : n.campus?.word, internal?.iso && internal.state === "date" ? `internal deadline ${internal.word}` : null, reminder.iso ? `your reminder ${reminder.word}` : null].filter(Boolean).join(" · ");
    return [{ id, meta, actions: n.actions.filter((a) => shown.has(a.id)), earlier: list.length - shown.size }];
  });
  groups.sort((a, b) => dateOf(a.id).localeCompare(dateOf(b.id)) || notices[a.id]!.title.localeCompare(notices[b.id]!.title));

  const reminders = facts.records
    .filter((r) => r.remindOn && base.notices.has(r.opportunityId) && !isGone(r.opportunityId))
    .sort((a, b) => a.remindOn!.localeCompare(b.remindOn!) || a.opportunityId.localeCompare(b.opportunityId))
    .map((r): ActivityReminder => {
      const id = r.opportunityId;
      noticeFor(id);
      const line = { id, day: short(r.remindOn!) };
      if (closed(id)) return { ...line, state: "off", said: "The sponsor no longer takes applications, so this will not return." };
      if (isLate(id)) {
        const { whose, date } = limitsOf(base.notices.get(id)!).cutoff!;
        return { ...line, state: "due", said: `Falls after the ${whose} (${short(date)}), so this is back already. Choose an earlier day or clear it.` };
      }
      return reminderState(id) === "due" ? { ...line, state: "due", said: "Due. It is back in Today." } : { ...line, state: "ahead", said: "Upcoming. It returns to Today that day." };
    });

  const settled = (base.settled ?? []).filter((s) => dayOf(s.settledAt) >= settledSince(today));
  const lastReply = new Map<string, number>();
  for (const s of settled) if (s.opportunityId && isCampusLine(s)) lastReply.set(s.opportunityId, Math.max(lastReply.get(s.opportunityId) ?? 0, Date.parse(s.settledAt)));

  const viewer = base.viewer.id;
  const left = Array.from(base.notices.keys())
    .filter((id) => isGone(id) && !closed(id) && (base.notices.get(id)!.check?.updatedBy === viewer || recordOf.has(id) || actionsOf.has(id) || lastReply.has(id)))
    .sort((a, b) => dateOf(a).localeCompare(dateOf(b)) || a.localeCompare(b))
    .map((id): ActivityLeft => {
      const n = noticeFor(id)!;
      const { check } = base.notices.get(id)!;
      const kept = recordOf.get(id)?.remindOn;
      return { id, said: `${n.campus!.word}${check?.updatedBy && check.updatedBy !== viewer ? ", recorded by a teammate" : ""}. No new outreach.${kept ? ` Your ${short(kept)} reminder will not bring it back.` : ""}` };
    });

  // What was recorded, each line with the moment it is sorted by.
  type Dated = ActivityLine & { at: string };
  const history: Dated[] = [];
  const whenOf = (day: string) => (day >= today ? "Today" : short(day));
  const about = (id: string | null, title: string | null): ActivityLine["notice"] => {
    const n = id ? noticeFor(id) : null;
    if (n) return { id: n.id, title: n.title, href: n.href };
    return title ? { id: null, title, href: null } : null;
  };
  const add = (key: string, kind: ActivityKind, at: string, text: string, notice: ActivityLine["notice"], undo: ActivityLine["undo"] = null) => history.push({ key, kind, at, text, when: whenOf(dayOf(at)), notice, undo });

  for (const s of settled) add(`settled:${s.id}`, isCampusLine(s) ? "reply" : "handled", s.settledAt, s.line, about(s.opportunityId, s.noticeTitle), s.undo ? { line: s.id, undo: s.undo } : null);
  // A reply recorded on the notice's own page, or more than thirty days ago, has no settled line. The record itself says what it was.
  const replyText = (c: CampusCheck) => `Reply recorded: ${STATE_WORD[c.state]}.${c.state === "known" && c.reportedDue ? ` Internal deadline ${short(c.reportedDue)}.` : ""}`;
  for (const [id, { check }] of Array.from(base.notices)) {
    if (!check || check.updatedBy !== viewer || Date.parse(check.updatedAt) <= (lastReply.get(id) ?? -Infinity) + SAME_SAVE_MS) continue;
    add(`reply:${id}`, "reply", check.updatedAt, replyText(check), about(id, null));
  }
  for (const r of facts.records) {
    const notice = about(r.opportunityId, null);
    if (!notice) continue;
    const note = r.note?.trim();
    if (note) add(`note:${r.opportunityId}`, "mine", r.noteAt ?? r.updatedAt, `Note: “${note}”`, notice);
    // Only the day it was set is kept. It sorts by the save that set it where that is still the last one.
    if (r.remindOn && r.remindSetOn) add(`reminder:${r.opportunityId}`, "reminder", dayOf(r.updatedAt) === r.remindSetOn ? r.updatedAt : `${r.remindSetOn}T20:00:00Z`, `Reminder set for ${short(r.remindOn)}`, notice);
  }
  for (const a of facts.actions) {
    const notice = about(a.opportunityId, null);
    if (!notice) continue;
    if (a.question) add(`action:${a.id}`, "question", a.doneAt ?? a.updatedAt, `${a.label}: “${a.question.text}”${a.doneAt ? " Checked off." : ""}`, notice);
    else add(`action:${a.id}`, "mine", a.doneAt ?? a.createdAt, `${a.doneAt ? "Action done" : "Action added"}: ${a.label}`, notice);
  }
  history.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.key.localeCompare(b.key));

  return {
    open: facts.actions.filter((a) => !a.doneAt && base.notices.has(a.opportunityId)).length,
    groups,
    reminders,
    left,
    history: history.map((l) => ({ key: l.key, kind: l.kind, text: l.text, when: l.when, notice: l.notice, undo: l.undo })),
    notices,
  };
}

/** Pure. "4 open actions". */
export const openActionsTitle = (n: number): string => (n === 0 ? "No open actions" : `${n} open ${n === 1 ? "action" : "actions"}`);
