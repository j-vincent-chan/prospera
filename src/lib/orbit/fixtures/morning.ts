/**
 * The morning brief in fixtures mode. Every person, notice, reply, note and
 * question here is invented. No real investigator or notice belongs in this
 * file: the repository is public.
 *
 * The day is Today's own invented day, with some of its rows taken away so
 * that a limited call, a reply and a choice of whom to ask all fall in the
 * first three. Nothing can be saved in fixtures mode, so each morning worth
 * looking at has a word in the address: `/orbit/morning?day=worked`.
 */
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TODAY, FIXTURE_VIEWER, type FixtureNoticeKey, type FixturePersonKey } from "@/lib/orbit/fixtures/data";
import type { MorningAction, MorningFacts, MorningRecord } from "@/lib/orbit/morning/model";
import type { CampusCheck, CheckState } from "@/lib/orbit/opportunity/campus";
import type { TodayFacts } from "@/lib/orbit/today";

/**
 * `start`: nothing done yet. `worked`: replies, a note, actions, a question
 * and a reminder recorded this morning. `returned`: reminders set last week
 * have come due. `clear`: nothing needs anyone.
 */
export const FIXTURE_DAYS = ["start", "worked", "returned", "clear"] as const;
export type FixtureDay = (typeof FIXTURE_DAYS)[number];
export const fixtureDayOf = (value: string | undefined): FixtureDay => FIXTURE_DAYS.find((d) => d === value) ?? "start";

const NOW = `${FIXTURE_TODAY}T17:10:00Z`;
const LAST_WEEK = "2026-12-16T17:10:00Z";
const LAST_WEEK_DAY = "2026-12-16";

const notice = (key: FixtureNoticeKey) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: FixturePersonKey) => FIXTURE_PEOPLE.find((p) => p.key === key)!;

/** The calls the brief asks the campus program about. */
const CALLS: readonly FixtureNoticeKey[] = ["spatial", "therapy", "tolerance"];
/** Notices whose conversations are left out, so the list opens with one reply and not four. */
const QUIET: ReadonlySet<string> = new Set([...CALLS, "memory" as const].map(notice));

const check = (state: CheckState, at: string, reportedDue: string | null = null, note: string | null = null): CampusCheck => ({ state, reportedDue, note, updatedBy: FIXTURE_VIEWER.id, updatedByName: FIXTURE_VIEWER.name, updatedAt: at });
const record = (key: FixtureNoticeKey, at: string, over: Partial<MorningRecord>): MorningRecord => ({ opportunityId: notice(key), note: null, remindOn: null, remindSetOn: null, updatedAt: at, ...over });
const action = (n: number, key: FixtureNoticeKey, at: string, label: string, over: Partial<MorningAction> = {}): MorningAction => ({ id: `00000000-0000-4000-8000-00000000a${String(n).padStart(3, "0")}`, opportunityId: notice(key), label, doneAt: null, question: null, createdAt: at.replace("17:10:00", `17:10:${String(n).padStart(2, "0")}`), updatedAt: at, ...over });

type Kept = { checks: Partial<Record<FixtureNoticeKey, CampusCheck>>; records: MorningRecord[]; actions: MorningAction[] };

const KEPT: Record<FixtureDay, Kept> = {
  start: { checks: {}, records: [], actions: [] },
  clear: { checks: {}, records: [], actions: [] },
  worked: {
    checks: { spatial: check("known", NOW, "2027-01-08", "By phone, from the program’s front desk."), therapy: check("asked", NOW), tolerance: check("selected", NOW) },
    records: [
      record("therapy", NOW, { note: "Asked the program whether UCSF teams can still apply. No answer yet.", remindOn: "2026-12-29", remindSetOn: FIXTURE_TODAY }),
      record("early", NOW, { note: "Sana would like to talk in January. Look for a time in the first full week." }),
    ],
    actions: [
      action(1, "spatial", NOW, "Ask whether a UCSF team is already preparing a proposal", { doneAt: NOW }),
      action(2, "spatial", NOW, `Question for ${person("sana").name}`, { question: { investigatorId: person("sana").id, text: "Do you already know of a UCSF team preparing a proposal for this call?", internalDue: null } }),
      action(3, "therapy", NOW, "Check whether UCSF teams can still apply"),
      action(4, "early", NOW, "Read the notice’s eligibility section"),
      action(5, "early", NOW, "Look up the program officer’s name", { doneAt: NOW }),
    ],
  },
  returned: {
    checks: { spatial: check("asked", LAST_WEEK), therapy: check("open", LAST_WEEK), tolerance: check("selected", LAST_WEEK) },
    records: [
      record("spatial", LAST_WEEK, { note: "Asked the program about the campus selection. Waiting for a reply.", remindOn: FIXTURE_TODAY, remindSetOn: LAST_WEEK_DAY }),
      record("therapy", LAST_WEEK, { remindOn: "2026-12-29", remindSetOn: LAST_WEEK_DAY }),
      record("tolerance", LAST_WEEK, { note: "Another campus team goes forward this round.", remindOn: FIXTURE_TODAY, remindSetOn: LAST_WEEK_DAY }),
    ],
    actions: [action(1, "spatial", LAST_WEEK, "Check whether UCSF teams can still apply"), action(2, "spatial", LAST_WEEK, "Confirm the internal deadline with the program")],
  },
};

/** One invented morning, made from Today's invented day. */
export function fixtureMorning(base: TodayFacts, day: FixtureDay): Omit<MorningFacts, "routing"> {
  const { checks, records, actions } = KEPT[day];
  if (day === "clear") return { today: { ...base, matches: [], pairs: [], parents: [] }, records, actions };
  const notices = new Map(base.notices);
  for (const key of CALLS) {
    const entry = notices.get(notice(key));
    if (!entry) continue;
    // The spatial notice keeps its own sentence about a limit until there is a reply. The other two are on the published list.
    notices.set(notice(key), { ...entry, fresh: false, overlay: key === "spatial" ? null : { internalDue: null, cap: 1, listUrl: null }, check: checks[key] ?? null });
  }
  return {
    today: {
      ...base,
      notices,
      matches: base.matches.filter((m) => !QUIET.has(m.opportunityId)),
      pairs: base.pairs.filter((p) => p.opportunityId !== notice("memory")).map((p) => (QUIET.has(p.opportunityId) ? { ...p, state: "new" as const } : p)),
    },
    records,
    actions,
  };
}

/** The same morning as Activity shows it: the line kept with this morning's reply is on file too. */
export function fixtureActivity(base: TodayFacts, day: FixtureDay): Omit<MorningFacts, "routing"> {
  const facts = fixtureMorning(base, day);
  if (day !== "worked") return facts;
  const id = notice("spatial");
  const title = FIXTURE_NOTICES.find((n) => n.key === "spatial")!.title;
  const line = { id: "00000000-0000-4000-8000-000000000921", rowId: `campus:${id}`, opportunityId: id, noticeTitle: title, line: "Reply recorded: Open to UCSF teams. Internal deadline recorded: Jan 8.", undo: { do: "campus" as const, opportunityId: id, stamp: NOW, previous: null }, settledAt: NOW };
  return { ...facts, today: { ...facts.today, settled: [line, ...(facts.today.settled ?? [])] } };
}
