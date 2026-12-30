/**
 * Insights in fixtures mode (Insights plan). Every person, notice and message
 * here is invented. No real investigator or notice belongs in this file: the
 * repository is public.
 *
 * The six people the other screens share are too few to reach any threshold
 * in `insights/rules.ts`, so the Briefing adds the rest of the invented
 * network the Connections map draws. What is on record for the six is the
 * story every screen tells. The others have assessments and messages here
 * only, and no page of their own, so they are named and not linked.
 *
 * `?show=` opens the Briefing as it reads when a source is missing or there
 * is little to say (`INSIGHTS_CASES`). It is read in fixtures mode only.
 */
import { buildPack } from "@/lib/orbit/connections/pack";
import { joinKey, togetherOf, type Together } from "@/lib/orbit/connections/together";
import { fixtureNetInput, fixtureOthers } from "@/lib/orbit/fixtures/connections";
import { FIXTURE_COMMUNITIES, FIXTURE_MATCHES, FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureAssessed, fixtureCatalogIndex, FIXTURE_WATCHED } from "@/lib/orbit/fixtures/opportunities";
import { FIXTURE_EXTRAS, fixtureCatalog } from "@/lib/orbit/fixtures/catalog";
import { fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { motionsOf } from "@/lib/orbit/insights/ahead";
import { buildAsking, buildContinuity, buildPositioning, buildTeams, buildUnasked, splitRenewals, renewRow, campusDates, noticeItems, noticeKey, scopeKey, timeOf, unaskedFits, type BriefingFacts, type BriefingPair, type SentAsk } from "@/lib/orbit/insights/briefing";
import type { FieldFacts, NoticeField } from "@/lib/orbit/insights/field";
import { FIELDS, KEPT_SHELVES } from "@/lib/orbit/insights/field-list";
import type { PersonFields, ShelfKey } from "@/lib/orbit/insights/fields";
import { signatureOf, type SetAside } from "@/lib/orbit/insights/settle";
import type { AwardFacts } from "@/lib/orbit/people/profile";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import type { CampusCheck, PublishedOverlay } from "@/lib/orbit/opportunity/campus";
import { OPEN_STATES, type OrbitState } from "@/lib/orbit/state";
import type { TodayPair } from "@/lib/orbit/today";
import { matchKey } from "@/lib/review/decisions";

/** The day and the community a fixtures view is about. */
export function fixtureInsightsScope(slug: string | null): { today: string; community: { label: string; slug: string } | null } {
  const community = FIXTURE_COMMUNITIES.find((c) => c.slug === slug);
  return { today: FIXTURE_TODAY, community: community ? { label: community.label, slug: community.slug } : null };
}

/** What `?show=` can ask for, and what each one shows. */
export const INSIGHTS_CASES = {
  quiet: "Nothing stands out",
  "no-lean": "The asking leans on nobody, and many people have no message on record",
  spread: "Unasked fits with no community standing out",
  late: "Unasked fits with no run-up left",
  "cut-short": "More assessments than one read holds",
  "no-matching": "A team without matching",
  "fit-unread": "Fit results could not be read",
  "no-messages": "Messages could not be read",
  "no-standing": "Where people stand could not be read",
  "no-coverage": "The coverage view could not be read",
  "no-catalog": "The catalog could not be read",
  "no-people": "The directory could not be read",
  "no-internal": "Internal deadlines could not be read",
  empty: "A community with nobody in it",
  "set-aside": "One finding, one person and two notices set aside, and a finding whose count changed",
  "all-set-aside": "Everything set aside",
  back: "A finding, a person and a notice that are back because the record changed, and one that is new",
  "no-tables": "A database without the two tables step 4 adds",
  "no-awards": "NIH awards could not be read",
  "no-together": "Papers together could not be read",
  "awards-off": "A site that does not read Atlas",
  "settle-unread": "What was set aside could not be read",
  "no-fields": "Fields of science could not be worked out",
  "few-read": "Most notices have not been read for their subjects",
  bridges: "Two fields whose people share subjects and no papers",
  leads: "A viewer with possible leads turned on",
} as const;
export type InsightsCase = keyof typeof INSIGHTS_CASES;

/** Close fits nobody has asked about, on notices of the invented catalog. */
const UNASKED: ReadonlyArray<readonly [person: string, title: string]> = [
  ["Dmitri Eriksen", "Digital tools for stroke recovery"],
  ["Dmitri Eriksen", "Biomarkers of preterm birth"],
  ["Dmitri Eriksen", "Biomarkers of sleep apnea"],
  ["Elena Bergstrom", "Mechanisms of influenza"],
  ["Elena Bergstrom", "Biomarkers of preterm birth"],
  ["Elena Bergstrom", "New approaches to antibiotic resistance"],
  ["Hana Petrov", "Biomarkers of heart failure"],
  ["Arjun Tanaka", "Mechanisms of tuberculosis"],
  ["Naomi Yilmaz", "Biomarkers of malaria vaccines"],
];

/** Worth checking, and nobody has asked. */
const WORTH: ReadonlyArray<readonly [person: string, title: string]> = [
  ["Freya Underhill", "Mechanisms of influenza"],
  ["Freya Underhill", "Mechanisms of tuberculosis"],
  ["Tariq Varga", "Mechanisms of tuberculosis"],
  ["Zara Ashdown", "Mechanisms of influenza"],
  ["Mira Chen", "Biomarkers of HIV prevention"],
  ["Clara Rasmus", "Biomarkers of heart failure"],
  ["Priya Anand", "Biomarkers of heart failure"],
  // Two team awards. Between them the people in range have papers, shared subjects, or nothing on record.
  ["Noor Vance", "Cell therapy for refractory autoimmunity"],
  ["Wei Zhao", "Cell therapy for refractory autoimmunity"],
  ["Arjun Tanaka", "Cell therapy for refractory autoimmunity"],
  ["Mateo Halloran", "Data science for emerging viruses"],
  ["Sofia Abara", "Data science for emerging viruses"],
  ["Naomi Yilmaz", "Data science for emerging viruses"],
  // Two people in range for one notice who share subjects and no paper.
  ["Arjun Tanaka", "Immune tolerance in type 1 diabetes"],
  ["Priya Anand", "Biomarkers of sleep apnea"],
];

/** Open notices the most-asked people were written to about. Their other asks were about notices that have since closed. */
const ASKED_ABOUT = ["Mechanisms of influenza", "Mechanisms of tuberculosis", "Biomarkers of HIV prevention", "Biomarkers of heart failure"];

/** How many notices each person was written to about in the last twelve months. The six have what the story gives them. */
const ASKS: Readonly<Record<string, number>> = {
  "Ada Lindqvist": 5, "Jonah Reyes": 5, "Kai Okafor": 4, "Lena Brandt": 4, "Noor Vance": 4,
  "Mira Chen": 2, "Henrik Marchetti": 1, "Amara Sato": 3, "Kwame Novak": 2, "Yuki Castellan": 2, "Wei Zhao": 3, "Priya Anand": 1,
  "Ravi Bell": 2, "Clara Rasmus": 3, "Tomas Okoro": 3, "Arjun Tanaka": 1, "Luca Zamora": 2, "Freya Underhill": 1,
};
const ASK_DAYS_SENT = ["2026-02-11", "2026-04-23", "2026-07-08", "2026-09-17", "2026-11-19"];

/**
 * NIH awards of the invented network, by type and end date. The six have the
 * ones their own pages show. No NIH institute has the letters XX. Anyone not
 * named here has none on record, and null is someone whose awards were never
 * loaded.
 */
const AWARDS: Readonly<Record<string, ReadonlyArray<readonly [type: string, end: string]> | null>> = {
  "Lena Brandt": [["U01", "2027-11-30"]],
  "Wei Zhao": [["R01", "2027-12-31"], ["P30", "2031-05-31"]],
  "Kai Okafor": [["R01", "2028-01-31"]],
  "Hana Petrov": [["R01", "2027-04-30"], ["R01", "2028-02-29"]],
  "Tomas Okoro": [["U01", "2028-02-29"]],
  "Freya Underhill": [["R01", "2028-05-31"]],
  "Ravi Bell": [["R01", "2027-03-31"]],
  "Ada Lindqvist": [["R01", "2027-05-31"]],
  "Amara Sato": [["K23", "2027-09-30"]],
  "Clara Rasmus": [["R01", "2027-03-31"], ["R21", "2027-09-30"]],
  "Jonah Reyes": [["R01", "2027-06-30"], ["R01", "2031-06-30"]],
  "Priya Anand": [["T32", "2029-06-30"]],
  "Kwame Novak": null,
};

/** The office has been in touch once a place on a notice is past the shortlist. */
const IN_TOUCH: ReadonlySet<string> = new Set(["contacted", "replied_interested", "replied_maybe", "replied_not_now", "declined", "bounced"]);

function world(): Omit<BriefingFacts, "community" | "watched" | "classic"> {
  const others = fixtureOthers();
  const idOf = new Map(others.map((p) => [p.name, p.id]));
  const index = fixtureCatalogIndex();
  const noticeOf = new Map(index.entries.map((e) => [e.notice.title, e.notice.id]));
  const need = (map: ReadonlyMap<string, string>, name: string): string => {
    const id = map.get(name);
    if (!id) throw new Error(`fixtures/insights: nothing is called "${name}"`);
    return id;
  };

  // The story as Today tells it, with the date too near to start and the forecast its strip shows.
  const story = fixtureTodayFacts({ community: null, includeLeads: false, extras: true });
  const extras: CatalogNotice[] = [FIXTURE_EXTRAS.short, FIXTURE_EXTRAS.forecast];
  const pairs: BriefingPair[] = [];
  for (const p of story.pairs) if (p.tier !== "exploratory") pairs.push({ opportunityId: p.opportunityId, personId: p.investigatorId, tier: p.tier, state: p.state });
  for (const [person, title] of UNASKED) pairs.push({ opportunityId: need(noticeOf, title), personId: need(idOf, person), tier: "strong", state: "new" });
  for (const [person, title] of WORTH) pairs.push({ opportunityId: need(noticeOf, title), personId: need(idOf, person), tier: "moderate", state: "new" });

  const sends: SentAsk[] = FIXTURE_MATCHES.filter((m) => m.contactedAt).map((m) => ({ personId: m.personId, itemId: `item-${m.noticeKey}`, noticeId: m.noticeId, day: m.contactedAt! }));
  Object.entries(ASKS).forEach(([name, asks], k) => {
    const personId = need(idOf, name);
    for (let i = 0; i < asks; i++) {
      // The most recent asks of the most-asked are about notices still open.
      const title = asks >= 4 && i >= asks - 2 ? ASKED_ABOUT[(k + i) % ASKED_ABOUT.length]! : null;
      const day = ASK_DAYS_SENT[(ASK_DAYS_SENT.length - asks + i + ASK_DAYS_SENT.length) % ASK_DAYS_SENT.length]!;
      const itemId = title ? `item-${title}` : `item-closed-${name}-${i}`;
      const noticeId = title ? need(noticeOf, title) : null;
      sends.push({ personId, itemId, noticeId, day });
      // A follow-up a week on, which is not a second ask.
      if (i === 0) sends.push({ personId, itemId, noticeId, day: `${day.slice(0, 8)}${String(Number(day.slice(8)) + 7).padStart(2, "0")}` });
      if (title) pairs.push({ opportunityId: noticeId!, personId, tier: "moderate", state: name === "Kai Okafor" ? "developing" : "asked" });
    }
  });

  const open = new Map<string, number>();
  const stands = new Map<string, OrbitState>();
  for (const p of pairs) {
    stands.set(matchKey(p.opportunityId, p.personId), p.state);
    if (OPEN_STATES.has(p.state)) open.set(p.personId, (open.get(p.personId) ?? 0) + 1);
  }
  const people = [...FIXTURE_PEOPLE.map((p) => ({ id: p.id, name: p.name, role: p.role, open: open.get(p.id) ?? 0 })), ...others.map((p) => ({ id: p.id, name: p.name, role: p.role, open: open.get(p.id) ?? 0, page: false as const }))];
  const membersOf = (slug: string) => new Set([...FIXTURE_PEOPLE, ...others].filter((p) => p.communities.includes(slug)).map((p) => p.id));
  const written = new Set([...sends.map((s) => s.personId), ...FIXTURE_MATCHES.filter((m) => m.records.recipient && IN_TOUCH.has(m.records.recipient.status)).map((m) => m.personId)]);
  const overlays = new Map<string, PublishedOverlay>();
  const checks = new Map<string, CampusCheck>();
  for (const [id, n] of Array.from(story.notices)) {
    if (n.overlay) overlays.set(id, n.overlay);
    if (n.check) checks.set(id, n.check);
  }
  const named = new Map(people.map((p) => [p.id, p.name]));
  const motion = motionsOf({ today: FIXTURE_TODAY, matches: story.matches, pairs: pairs.map((p) => ({ opportunityId: p.opportunityId, investigatorId: p.personId, name: named.get(p.personId)!, tier: p.tier, state: p.state, eligibility: null }) as TodayPair) });
  const ids = index.entries.map((e) => e.notice.id);
  const assessed = fixtureAssessed(ids);

  return {
    today: FIXTURE_TODAY,
    calendar: "ucsf",
    people,
    communities: FIXTURE_COMMUNITIES.map((c) => ({ slug: c.slug, label: c.label, members: membersOf(c.slug), since: c.slug === "immunox" ? "2026-03-02" : "2026-10-05" })),
    matching: "ready",
    pairs,
    cutShort: false,
    standingRead: true,
    notices: new Map([...index.entries.map((e) => e.notice), ...extras].map((n) => [n.id, n])),
    internal: new Map([...Array.from(fixtureCatalog().limited), ...Array.from(campusDates({ overlays, checks, noticeOf: (id) => story.notices.get(id)?.notice, today: FIXTURE_TODAY, calendar: "ucsf" }))]),
    motion,
    watching: FIXTURE_WATCHED,
    messages: { written, sends },
    stands,
    coverage: { assessments: FIXTURE_MATCHES.length + UNASKED.length + WORTH.length, waiting: new Set(ids.filter((id) => !assessed.has(id))) },
    withRecord: new Set(people.filter((p) => p.name !== "Nils Delacroix").map((p) => p.id)),
    awards: new Map<string, AwardFacts[] | null>([
      ...FIXTURE_PEOPLE.map((p) => [p.id, fixtureResearch(p.id)?.grants ?? null] as const),
      ...others.map((p, i) => [p.id, AWARDS[p.name] === null ? null : (AWARDS[p.name] ?? []).map(([type, end], k): AwardFacts => ({ key: `fixture-award-${i}-${k}`, title: "An invented award", number: `${type}XX97${String(i).padStart(2, "0")}0${k}`, status: "active", end }))] as const),
    ]),
    // The map's own people, by name: only the directory's six carry Prospera's id on it.
    together: togetherOf(buildPack(fixtureNetInput(), { generation: null, resultsDate: null }), ([, name, investigatorId]) => investigatorId ?? idOf.get(name) ?? null),
    fields: fixtureFields(people, [...index.entries.map((e) => e.notice), ...extras]),
    leads: null,
    settle: { state: "ready", asides: [], seen: null },
    atlasAsOf: "2026-12-19",
  };
}

// ---------------------------------------------------------------------------
// Fields of science
// ---------------------------------------------------------------------------

/** By department: [field, theme, papers]. The people in it also hold what `ALSO_IN` adds. */
const DEPARTMENT_FIELDS: ReadonlyArray<readonly [department: string, ...Array<readonly [ShelfKey, string, number]>]> = [
  ["Immunology", ["t_b_cells", "T-Lymphocytes, Regulatory", 21], ["autoimmunity", "Autoimmune Diseases", 9]],
  ["Islet Biology", ["type1_islets", "Islets of Langerhans", 18]],
  ["Epidemiology", ["type1_islets", "Diabetes Mellitus, Type 1", 14]],
  ["Pathology", ["t_b_cells", "Immunologic Memory", 7], ["innate", "Inflammation", 12]],
  ["Medicine", ["autoimmunity", "Autoimmune Diseases", 11]],
  ["Cell Biology", ["genes_cells", "Cell Survival", 6]],
];
const ALSO_IN: Readonly<Record<string, readonly [ShelfKey, string, number]>> = {
  "Arjun Tanaka": ["infection", "Tuberculosis", 8],
  "Naomi Yilmaz": ["infection", "Malaria", 6],
  "Mateo Halloran": ["infection", "Virus Diseases", 4],
  "Dmitri Eriksen": ["brain", "Stroke", 5],
  "Hana Petrov": ["heart_kidney", "Heart Failure", 7],
  "Clara Rasmus": ["heart_kidney", "Heart Failure", 3],
  "Wei Zhao": ["mesh:C08", "Asthma", 4],
};
/** Atlas has no themes for one, and too few recent papers for another. A third is not in Atlas. */
const UNPLACED: Readonly<Record<string, PersonFields["why"] | "not in Atlas">> = { "Greta Corwin": "no_themes", "Emeka Brightwater": "few_recent", "Nils Delacroix": "not in Atlas" };

/** What each notice of the invented catalog is about, by words in its title: [words, field, subject]. */
const ABOUT: ReadonlyArray<readonly [words: RegExp, field: ShelfKey | null, subject: string]> = [
  [/type 1 diabetes|islet|beta cell|diabetes onset/i, "type1_islets", "Diabetes Mellitus, Type 1"],
  [/T cell memory/i, "t_b_cells", "Immunologic Memory"],
  [/autoimmunity/i, "autoimmunity", "Autoimmune Diseases"],
  [/inflamed tissue/i, "innate", "Inflammation"],
  [/HIV|tuberculosis|malaria|antibiotic|influenza|emerging viruses/i, "infection", "Communicable Diseases"],
  [/cancer|leukemia|tumor/i, "cancer", "Neoplasms"],
  [/stroke|Parkinson|epilepsy|pain|brain injury|\bALS\b|migraine|spinal/i, "brain", "Nervous System Diseases"],
  [/heart failure|blood pressure/i, "heart_kidney", "Cardiovascular Diseases"],
  [/asthma|sleep apnea|pulmonary/i, "mesh:C08", "Lung Diseases"],
  [/sickle/i, "mesh:C15", "Anemia, Sickle Cell"],
  [/Alzheimer|\baging|dementia|frailty|caregiver/i, "aging", "Aging"],
  [/depression|schizophrenia|suicide|anxiety|autism|opioid|stimulant/i, "mental_health", "Mental Disorders"],
  [/nicotine/i, "tobacco_alcohol", "Tobacco Use Disorder"],
  [/preterm|maternal|birth defects|children|adolescents|infertility/i, "pregnancy_child", "Pregnancy Complications"],
  [/osteoporosis|muscle/i, "bone_joint", "Musculoskeletal Diseases"],
  [/air pollution|smoke|water safety|lead exposure|pesticide|workplace|food safety/i, "environment_work", "Environmental Exposure"],
  [/violence|victim|reentry/i, "violence_safety", "Violence"],
  [/patient safety|readmissions|primary care|telehealth|workforce|nurse|community health|rural|diagnostic/i, "health_systems", "Health Services"],
  [/macular|glaucoma|vision/i, "mesh:C11", "Eye Diseases"],
  [/machine learning/i, "data_imaging", "Machine Learning"],
];
const SHELF_NAMES: ReadonlyArray<readonly [ShelfKey, string]> = [...FIELDS.map((f) => [f.key, f.name] as const), ...(Object.entries(KEPT_SHELVES) as Array<[ShelfKey, string]>), ["mesh:C11", "Eye Diseases"], ["mesh:C15", "Hemic and Lymphatic Diseases"]];

function fixtureFields(people: ReadonlyArray<{ id: string; name: string; role: string }>, notices: readonly CatalogNotice[]): FieldFacts {
  const own = new Map<string, PersonFields>();
  for (const p of people) {
    const why = UNPLACED[p.name];
    if (why === "not in Atlas") continue;
    const at = DEPARTMENT_FIELDS.find(([department]) => p.role.includes(department))?.slice(1) as Array<readonly [ShelfKey, string, number]> | undefined;
    const placed = why ? [] : [...(at ?? []), ...(ALSO_IN[p.name] ? [ALSO_IN[p.name]!] : [])].map(([field, theme, papers]) => ({ field, themes: [theme], papers }));
    own.set(p.id, { placed, why: placed.length ? null : ((why as PersonFields["why"]) ?? "no_field") });
  }
  const read = new Map<string, NoticeField>();
  notices.forEach((n, i) => {
    // One in fifty has not been read, and one in ninety could not be settled.
    if (i % 50 === 49) return;
    const hit = ABOUT.find(([words]) => words.test(n.title));
    const none = { shelves: [], research: true, subjects: [], quote: null };
    if (i % 90 === 89) read.set(n.id, { kind: "unsettled", ...none });
    else if (/^Training program|^Small business/.test(n.title)) read.set(n.id, { kind: "any", ...none });
    else if (!hit) read.set(n.id, { kind: "outside", ...none });
    else read.set(n.id, { kind: "subjects", shelves: hit[1] ? [hit[1]] : [], research: !/^(Community programs|Partnerships)/.test(n.title), subjects: [hit[2]], quote: `This invented notice is about ${n.title.replace(/^.* (of|in|to|for|and) /, "")}` });
  });
  return { names: new Map(SHELF_NAMES), people: own, notices: read, labels: new Set(["interviews as topic"]) };
}

/** Answers the invented team gave. `stale` is one given before the record changed. */
function settled(f: BriefingFacts, which: "some" | "all" | "stale"): BriefingFacts {
  const period = { funder: null, months: 6 as const };
  const stale = which === "stale";
  const [unasked, asking] = [buildUnasked(f, period), buildAsking(f, period)];
  const asides: SetAside[] = [];
  const add = (a: Pick<SetAside, "key" | "subject" | "signature" | "reason"> & Partial<SetAside>) => asides.push({ id: `00000000-0000-4000-8000-0000000009${String(asides.length).padStart(2, "0")}`, note: null, by: "Fixtures teammate", mine: false, day: "2026-12-12", at: `2026-12-12T18:00:${String(asides.length).padStart(2, "0")}Z`, undone: false, ...a });
  if (asking) add({ key: asking.key, subject: null, signature: stale ? signatureOf(asking.items.slice(1)) : asking.signature, reason: "in_hand", note: "We are widening the list in January." });
  if (which === "all" && unasked) add({ key: unasked.key, subject: null, signature: unasked.signature, reason: "not_now", by: null, mine: true, day: f.today });
  const renewing = buildContinuity(f, period);
  if (which === "all" && renewing) add({ key: renewing.key, subject: null, signature: renewing.signature, reason: "in_hand" });
  if (which === "all") for (const d of [...buildTeams(f, period).drafts, ...buildPositioning(f, { funder: null, field: null })]) add({ key: d.key, subject: null, signature: d.signature, reason: "in_hand" });
  const renewer = splitRenewals(f).groups[0]?.people[1];
  const own = which !== "all" && renewer ? renewRow(renewer, f, new Map()).target : null;
  if (own) add({ ...own, signature: stale ? own.signature.replace(/:\d{8}/, ":20270630") : own.signature, reason: "in_hand", note: "A renewal is being written." });
  const fit = unaskedFits(f, period)[1];
  if (which !== "all" && fit && unasked) add({ key: unasked.key, subject: { kind: "pair", id: matchKey(fit.notice.id, fit.person.id) }, signature: signatureOf([{ id: matchKey(fit.notice.id, fit.person.id), day: stale ? "2026-12-30" : fit.date }]), reason: "record_wrong", note: "The project ended.", by: null, mine: true });
  const open = Array.from(f.notices?.values() ?? []).find((n) => n.title === "Biomarkers of preterm birth");
  const date = open && timeOf(open, f, "2099-01-01")?.date;
  if (which !== "all" && open && date) add({ key: noticeKey(open.id), subject: null, signature: signatureOf(noticeItems(open.id, stale ? "2026-12-30" : date)), reason: "not_now" });
  const forecast = Array.from(f.notices?.values() ?? []).find((n) => n.bucket === "forecasted" && n.opens);
  if (which === "some" && forecast) add({ key: noticeKey(forecast.id), subject: null, signature: signatureOf(noticeItems(forecast.id, forecast.opens!.slice(0, 10))), reason: "in_hand" });
  return { ...f, settle: { state: "ready", asides, seen: { day: "2026-12-18", findings: stale ? { [`asking:${scopeKey(f)}`]: "5.a" } : { [`asking:${scopeKey(f)}`]: "5.a", [`unasked:${scopeKey(f)}`]: "4.a", [`continuity:${scopeKey(f)}`]: "4.a" } } } };
}

const CASES: Record<InsightsCase, (f: BriefingFacts) => BriefingFacts> = {
  quiet: (f) => ({ ...f, pairs: f.pairs.filter((p) => p.state !== "new"), messages: { written: new Set(f.people!.map((p) => p.id)), sends: [] }, awards: new Map(f.people!.map((p) => [p.id, []])), fields: { ...(f.fields as FieldFacts), people: new Map(f.people!.map((p) => [p.id, { placed: [{ field: "genes_cells", themes: ["Gene Expression"], papers: 4 }], why: null }])) } }),
  "no-lean": (f) => ({ ...f, messages: { ...f.messages!, sends: [] } }),
  spread: (f) => {
    const kept = new Set(["Naomi Yilmaz", "Arjun Tanaka", "Hana Petrov"].map((name) => f.people!.find((p) => p.name === name)?.id));
    return { ...f, pairs: f.pairs.filter((p) => p.state !== "new" || kept.has(p.personId)) };
  },
  late: (f) => ({ ...f, notices: new Map(Array.from(f.notices!).map(([id, n]) => [id, f.pairs.some((p) => p.opportunityId === id) ? { ...n, due: "2027-01-08", loi: null } : n])) }),
  "cut-short": (f) => ({ ...f, cutShort: true }),
  "no-matching": (f) => ({ ...f, matching: "not_set_up", pairs: [], coverage: null, withRecord: null, people: f.people!.map((p) => ({ ...p, open: null })) }),
  "fit-unread": (f) => ({ ...f, matching: "unavailable", pairs: [], people: f.people!.map((p) => ({ ...p, open: null })) }),
  "no-messages": (f) => ({ ...f, messages: null }),
  "no-standing": (f) => ({ ...f, standingRead: false, motion: null, messages: null, stands: new Map(), people: f.people!.map((p) => ({ ...p, open: null })) }),
  "no-coverage": (f) => ({ ...f, coverage: null }),
  "no-catalog": (f) => ({ ...f, notices: null, watched: null, watching: null, people: f.people!.map((p) => ({ ...p, open: null })) }),
  "no-people": (f) => ({ ...f, people: null }),
  "no-internal": (f) => ({ ...f, internal: null }),
  empty: (f) => ({ ...f, people: [], communities: f.communities.map((c) => ({ ...c, members: new Set<string>(), since: null })) }),
  "set-aside": (f) => settled(f, "some"),
  "all-set-aside": (f) => settled(f, "all"),
  back: (f) => settled(f, "stale"),
  "no-tables": (f) => ({ ...f, settle: { state: "missing" } }),
  "no-awards": (f) => ({ ...f, awards: null }),
  "no-together": (f) => ({ ...f, together: null }),
  "awards-off": (f) => ({ ...f, awards: "off", together: "off", fields: "off", atlasAsOf: null }),
  "settle-unread": (f) => ({ ...f, settle: { state: "unread" } }),
  "no-fields": (f) => ({ ...f, fields: null }),
  "few-read": (f) => ({ ...f, fields: typeof f.fields === "object" && f.fields ? { ...f.fields, notices: new Map(Array.from(f.fields.notices).filter((_, i) => i % 3 === 0)) } : f.fields }),
  bridges: (f) => {
    const t = f.together as Together;
    const of = (department: string) => f.people!.filter((p) => p.role?.includes(department));
    const joins = new Map(t.joins);
    for (const [i, a] of Array.from(of("Islet Biology").entries())) for (const [k, b] of Array.from(of("Pathology").entries())) if ((i + k) % 3 === 0) joins.set(joinKey(a.id, b.id), { papers: 0, other: null, subjects: k % 2 ? ["Tissue injury", "Cell survival"] : ["Tissue maps", "Interviews as Topic", "Tissue injury"] });
    return { ...f, together: { ...t, joins } };
  },
  leads: (f) => ({ ...f, leads: new Set(Array.from(f.notices!.values()).filter((n) => /^(Biomarkers|Mechanisms) of/.test(n.title)).map((n) => n.id)) }),
};

/** The Briefing's facts in the invented world, for everyone or one community. */
export function fixtureBriefingFacts(opts: { community: string | null; show?: string | null; watched: BriefingFacts["watched"]; classic?: boolean }): BriefingFacts {
  const all = world();
  const { community } = fixtureInsightsScope(opts.community);
  const chosen = community ? all.communities.filter((c) => c.slug === community.slug) : all.communities;
  const members = community ? chosen[0]!.members! : null;
  const facts: BriefingFacts = {
    ...all,
    community,
    communities: chosen,
    people: all.people!.filter((p) => !members || members.has(p.id)),
    pairs: all.pairs.filter((p) => !members || members.has(p.personId)),
    watched: opts.watched,
    classic: opts.classic ?? false,
  };
  return opts.show && Object.hasOwn(CASES, opts.show) ? CASES[opts.show as InsightsCase](facts) : facts;
}
