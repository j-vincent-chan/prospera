/**
 * "Your record" in fixtures mode: the invented person the fixtures link
 * opens, their invented record, and a few invented changes, so that every
 * state a change can be in is there to look at. Fixtures mode refuses every
 * write, so none of these can be produced by pressing.
 */
import { FIXTURE_PEOPLE, FIXTURE_TEAM, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import type { RecordFacts } from "@/lib/orbit/record/model";
import { NOT_MINE, type Correction } from "@/lib/orbit/record/rules";

const at = (daysAgo: number, hour = 17): string => {
  const d = new Date(`${FIXTURE_TODAY}T${String(hour).padStart(2, "0")}:00:00Z`);
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString();
};
const base = { note: null, undoneAt: null, replaced: false, sentAt: null, atlas: null } as const;

/** The invented changes of the person the fixtures link opens. Empty for everyone else. */
export function fixtureCorrections(personId: string): Correction[] {
  const maya = FIXTURE_PEOPLE.find((p) => p.key === "maya")!;
  if (personId !== maya.id) return [];
  return [
    { ...base, id: "fixture-change-1", kind: "grant", key: "fixture-award-maya", label: "Regulatory T cells and beta cell survival", field: "end_date", oldValue: "2027-08-31", newValue: "2028-08-31", note: "A one-year extension without new money, approved this month.", createdAt: at(0) },
    { ...base, id: "fixture-change-2", kind: "paper", key: "fixture-maya-0-02", label: "New models for T cell regulation", field: "not_mine", oldValue: "mine", newValue: NOT_MINE, createdAt: at(2) },
    { ...base, id: "fixture-change-3", kind: "trial", key: null, label: "NCT00000099", field: "add", oldValue: null, newValue: "NCT00000099", createdAt: at(3) },
    { ...base, id: "fixture-change-4", kind: "grant", key: "fixture-award-maya-2022", label: "A center for single-cell immune profiling", field: "part", oldValue: "Component Contact PI", newValue: "Contact PI", createdAt: at(9), sentAt: at(9, 18), atlas: { status: "declined", reason: "NIH lists a different contact investigator for the center.", decidedAt: at(6) } },
    { ...base, id: "fixture-change-5", kind: "paper", key: "fixture-maya-0-01", label: "A single-cell view of T cell regulation", field: "part", oldValue: "middle", newValue: "last", createdAt: at(12), undoneAt: at(11) },
  ];
}

/** `changes` lays the invented changes over the page; without it the page is as it is before the person has changed anything. `person` picks another invented person, who has none. `look` is a looking aid (`?record=`): someone Atlas does not hold, a copy that cannot be read, and a database that cannot keep changes. */
export function fixtureRecordFacts(opts: { changes?: boolean; person?: string; look?: string | string[] } = {}): RecordFacts {
  if (opts.look === "none") return fixtureRecordFacts({ person: "theo" });
  if (opts.look === "unread") return { ...fixtureRecordFacts(), state: "unavailable", record: null };
  if (opts.look === "unkept") return { ...fixtureRecordFacts(), corrections: null };
  const person = FIXTURE_PEOPLE.find((p) => p.key === (opts.person ?? "maya")) ?? FIXTURE_PEOPLE.find((p) => p.key === "maya")!;
  const record = fixtureResearch(person.id);
  return { name: person.name, office: FIXTURE_TEAM.name, today: FIXTURE_TODAY, state: record ? "ready" : "not_in_atlas", record, corrections: opts.changes ? fixtureCorrections(person.id) : [], sendOn: false };
}
