import { describe, expect, it } from "vitest";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";
import { fixturePeopleFacts, fixturePersonFacts, fixturePublications } from "@/lib/orbit/fixtures/people";
import { personHref } from "@/lib/orbit/paths";
import { awardsFrom, AWARDS_SHOWN, buildPeople, buildPerson, coreProject, filterPeople, isOpenPair, type PersonFacts } from "./model";

const id = (key: string): string => FIXTURE_PEOPLE.find((p) => p.key === key)!.id;
const notice = (key: string): string => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: string, over: Partial<PersonFacts> = {}, opts: { papers?: number; community?: string | null } = {}) =>
  buildPerson({ ...fixturePersonFacts(id(key), { community: opts.community ?? null, calendar: "ucsf", papers: opts.papers ?? null })!, ...over });

describe("the People list", () => {
  const page = buildPeople(fixturePeopleFacts({ community: null }));
  const row = (key: string) => page.rows.find((r) => r.id === id(key))!;

  it("lists everyone with what they work on, how many are open, the last funded year and what is open with the office", () => {
    expect(page.overline).toBe("Investigators · All communities");
    expect(page.headline).toBe("Who needs what.");
    expect(page.rows).toHaveLength(6);
    expect(row("maya")).toMatchObject({
      name: "Maya Chen",
      href: `/orbit/people/${id("maya")}`,
      role: "Associate Professor of Immunology",
      works: "T cell regulation · Type 1 diabetes · Islet biology · Tissue immunity",
      open: 3,
      openWord: "3 opportunities",
      lastFunded: "2027",
      office: { title: "Immune tolerance in type 1 diabetes", state: "asked", stateWord: "Asked", more: 0, href: `/orbit/opportunities/${notice("tolerance")}` },
    });
    expect(row("ines")).toMatchObject({ open: 1, openWord: "1 opportunity", office: null, officeWord: "No contact on record" });
  });

  it("shows the one conversation that most needs the office, and how many more there are", () => {
    expect(row("theo").office).toMatchObject({ title: "Spatial maps of inflamed tissue", stateWord: "Question" });
    expect(row("sana").office).toMatchObject({ title: "New investigators in autoimmunity", stateWord: "Interested" });
    // Two messages are out to Omar. One was written by hand about a notice Prospera never read against his record.
    expect(row("omar").office).toMatchObject({ title: "Predicting diabetes onset in children", stateWord: "Asked", more: 1 });
  });

  it("puts whoever needs the office first, then whoever has the most open, then by name", () => {
    expect(page.rows.map((r) => r.name)).toEqual(["Theo Shah", "Sana Ellis", "Maya Chen", "Omar Bell", "Eli Navarro", "Inés Duarte"]);
  });

  it("counts the same notices the person's own page lists", () => {
    for (const p of FIXTURE_PEOPLE) expect(buildPerson(fixturePersonFacts(p.id, { community: null, calendar: "ucsf" })!).open.rows.length, p.name).toBe(row(p.key).open);
  });

  it("says once that none in range is not the same as nothing fits", () => {
    expect(page.notes).toEqual(["Open counts only the notices Prospera has read against a person’s record. None in range does not mean nothing fits."]);
  });

  it("narrows to a community and carries it in every link", () => {
    const narrowed = buildPeople(fixturePeopleFacts({ community: "immunox" }));
    expect(narrowed.overline).toBe("Investigators · ImmunoX");
    expect(narrowed.rows.map((r) => r.name).sort()).toEqual(["Inés Duarte", "Maya Chen", "Sana Ellis"]);
    expect(narrowed.rows.every((r) => r.href.endsWith("?community=immunox"))).toBe(true);
    expect(narrowed.rows.find((r) => r.office)!.office!.href).toContain("?community=immunox");
  });

  it("counts nothing as open when matching is not set up, and says why", () => {
    const off = buildPeople({ ...fixturePeopleFacts({ community: null }), matching: "not_set_up" });
    expect(off.rows.every((r) => r.open == null && r.openWord === "Not counted")).toBe(true);
    expect(off.notes).toEqual(["Matching is not set up for this team, so nothing is counted as open."]);
    expect(buildPeople({ ...fixturePeopleFacts({ community: null }), matching: "unavailable" }).notes).toEqual(["The assessments could not be read just now, so nothing is counted as open."]);
  });

  it("says a record could not be read, which is not the same as holding nothing", () => {
    const facts = fixturePeopleFacts({ community: null });
    const unread = buildPeople({ ...facts, awardsRead: false, officeRead: false, people: facts.people.map((p) => ({ ...p, lastFundedYear: null })), pairs: new Map() });
    expect(unread.rows.every((r) => r.lastFunded === "Could not be read" && r.officeWord === "Could not be read")).toBe(true);
    const none = buildPeople({ ...facts, people: facts.people.map((p) => ({ ...p, lastFundedYear: null, role: null, works: [] })), pairs: new Map() });
    expect(none.rows[0]).toMatchObject({ lastFunded: "None on record", officeWord: "No contact on record", role: "Department not on file", works: "Not on file", openWord: "None in range" });
  });

  it("says so when nobody is listed", () => {
    expect(buildPeople({ ...fixturePeopleFacts({ community: null }), people: [] }).empty).toBe("Nobody is in the directory yet.");
    expect(buildPeople({ ...fixturePeopleFacts({ community: "immunox" }), people: [] }).empty).toBe("Nobody in the directory belongs to ImmunoX.");
    expect(buildPeople({ ...fixturePeopleFacts({ community: null }), people: [], directoryRead: false }).empty).toBe("The directory could not be read just now.");
    expect(page.empty).toBeNull();
  });

  it("filters by every word typed, over the name, the department and the subjects", () => {
    expect(filterPeople(page.rows, "  ").length).toBe(6);
    expect(filterPeople(page.rows, "maya").map((r) => r.name)).toEqual(["Maya Chen"]);
    expect(filterPeople(page.rows, "spatial").map((r) => r.name).sort()).toEqual(["Sana Ellis", "Theo Shah"]);
    expect(filterPeople(page.rows, "professor diabetes onset").map((r) => r.name)).toEqual(["Inés Duarte"]);
    expect(filterPeople(page.rows, "nobody at all")).toEqual([]);
  });
});

describe("what counts as open", () => {
  it("is an open state on a notice that is still listed and has not closed", () => {
    expect(isOpenPair({ state: "new" }, { bucket: "open" } as never)).toBe(true);
    expect(isOpenPair({ state: "asked" }, { bucket: "open" } as never)).toBe(true);
    expect(isOpenPair({ state: "set_aside" }, { bucket: "open" } as never)).toBe(false);
    expect(isOpenPair({ state: "snoozed" }, { bucket: "open" } as never)).toBe(false);
    expect(isOpenPair({ state: "asked" }, { bucket: "closed" } as never)).toBe(false);
    expect(isOpenPair({ state: "asked" }, undefined)).toBe(false);
  });
});

describe("one person", () => {
  const maya = person("maya");

  it("heads the page with the name, the appointment and what is on record", () => {
    expect(maya).toMatchObject({
      name: "Maya Chen",
      firstName: "Maya",
      heading: "Maya Chen, PhD",
      overline: "Associate Professor of Immunology",
      works: "T cell regulation · Type 1 diabetes · Islet biology · Tissue immunity",
      meta: ["ImmunoX", "Diabetes Center", "86 verified papers", "1 award", "1 trial"],
      doNotContact: false,
    });
    expect(personHref(id("maya"), "immunox")).toBe(`/orbit/people/${id("maya")}?community=immunox`);
  });

  it("says an appointment is not on file, and leaves out a count that could not be read", () => {
    const page = person("eli", { awards: null, trials: null, publications: null });
    expect(page.overline).toBe("Islet Biology · Appointment not on file");
    expect(page.meta).toEqual(["Diabetes Center"]);
    expect(page.awards).toBeNull();
    expect(page.ring).toMatchObject({ read: false, words: ["The publication record could not be read just now."], label: "" });
    expect(person("eli", { person: { ...fixturePersonFacts(id("eli"), { community: null, calendar: "ucsf" })!.person, role: null, works: [], degrees: [] } })).toMatchObject({ overline: "Appointment not on file", works: null, heading: "Eli Navarro" });
    expect(person("eli", { awards: [], trials: 0, publications: [] }).meta).toEqual(["Diabetes Center", "No verified papers", "No awards on record"]);
  });

  it("draws the ring from verified papers, with a line of words for each part", () => {
    expect(maya.ring.ring.drawable).toBe(true);
    expect(maya.ring.lines.map((l) => [l.name, l.tone])).toEqual([["T cell regulation", 0], ["Type 1 diabetes", 1], ["Islet biology", 2], ["Tissue immunity", 3]]);
    expect(maya.ring.lines[0]!.line).toMatch(/^35 papers, 2010 to 2026, \d+ as first, last or corresponding author$/);
    expect(maya.ring.label).toBe("Maya Chen’s research from 2010 to 2026: T cell regulation, 35 papers; Type 1 diabetes, 26 papers; Islet biology, 15 papers; Tissue immunity, 10 papers.");
    expect(maya.ring.words).toEqual([]);
    expect(maya.ring.omissions).toEqual([]);
    expect(maya.ring.mini!.arcs).toHaveLength(4);
  });

  it("gives the same person the same ring every time", () => {
    expect(person("maya").ring).toEqual(maya.ring);
    const facts = fixturePersonFacts(id("maya"), { community: null, calendar: "ucsf" })!;
    expect(buildPerson({ ...facts, publications: [...facts.publications!].reverse() }).ring).toEqual(maya.ring);
  });

  it("never draws a publication that is not verified, and never counts one", () => {
    const rows = fixturePublications("maya");
    expect(rows.filter((r) => !r.verified)).toHaveLength(3);
    expect(maya.ring.ring.dashes).toHaveLength(86);
    expect(maya.ring.ring.dashes.some((d) => d.pmid.includes("unverified"))).toBe(false);
    expect(maya.ring.lines.some((l) => l.name.includes("somebody else"))).toBe(false);
    expect(maya.meta).toContain("86 verified papers");
  });

  it("never makes a theme of a general heading", () => {
    expect(fixturePublications("maya").some((r) => r.headings.some((h) => h.major && h.name.startsWith("Mice")))).toBe(true);
    expect(maya.ring.lines.some((l) => l.name.startsWith("Mice"))).toBe(false);
  });

  it("says what the ring leaves out", () => {
    const sana = person("sana");
    expect(sana.meta).toContain("40 verified papers");
    expect(sana.ring.ring.dashes).toHaveLength(38);
    expect(sana.ring.omissions).toEqual(["2 more verified papers are not indexed by PubMed yet, and are not drawn."]);
  });

  it("gives a plain sentence, and no ring, to someone with few papers", () => {
    const few = person("theo", {}, { papers: 5 });
    expect(few.ring.ring.drawable).toBe(false);
    expect(few.ring.ring.dashes).toEqual([]);
    expect(few.ring.lines).toEqual([]);
    expect(few.ring.mini).toBeNull();
    expect(few.ring.words[0]).toMatch(/^5 verified papers are on file for Theo, from \d{4} to \d{4}\.$/);
    expect(few.ring.words.at(-1)).toBe("The ring is drawn once 8 papers are indexed.");
    expect(person("theo", {}, { papers: 0 }).ring.words).toEqual(["No verified papers are on file for Theo.", "The ring is drawn from verified papers only, so there is nothing to draw."]);
  });

  it("lists what is open, nearest date first, with the tier, the date and where it stands", () => {
    expect(maya.open.heading).toBe("Open for Maya");
    expect(maya.open.note).toBeNull();
    expect(maya.open.rows.map((r) => [r.title, r.tier, r.stateWord, r.date, r.short])).toEqual([
      ["Islet repair after autoimmune injury", "worth_checking", "New", "Internal deadline Dec 29 · 8 days · 4 working", true],
      ["Immune tolerance in type 1 diabetes", "close_fit", "Asked", "Sponsor date Feb 16 · 57 days · 35 working", false],
      ["Tissue-resident T cell memory", "worth_checking", "Shortlisted", "Sponsor date Mar 12 · 81 days · 53 working", false],
    ]);
    expect(maya.open.rows[1]).toMatchObject({
      why: "Her single-cell studies show how regulatory T cells protect pancreatic islets, the central question here.",
      href: `/orbit/opportunities/${notice("tolerance")}`,
      evidenceHref: `/orbit/opportunities/${notice("tolerance")}?evidence=${id("maya")}`,
    });
  });

  it("offers a message only to someone who already has a place on the notice", () => {
    const [repair, tolerance, memory] = maya.open.rows;
    // New: deciding happens on the notice's own page.
    expect(repair!.write).toBeNull();
    expect(tolerance!.write).toEqual({ mode: "nudge", label: "Nudge", primary: false });
    expect(memory!.write).toEqual({ mode: "first", label: "Write", primary: true });
    expect(person("sana").open.rows[0]!.write).toEqual({ mode: "reply", label: "Reply", primary: true });
  });

  it("names the person's place in Outreach where they have one, so a call can be logged there", () => {
    const [repair, tolerance, memory] = maya.open.rows;
    expect(repair!.recipientId).toBeNull();
    expect(tolerance!.recipientId).toMatch(/^[0-9a-f-]{36}$/);
    expect(memory!.recipientId).toMatch(/^[0-9a-f-]{36}$/);
    expect(tolerance!.recipientId).not.toBe(memory!.recipientId);
  });

  it("offers no message to someone marked do not contact", () => {
    const facts = fixturePersonFacts(id("maya"), { community: null, calendar: "ucsf" })!;
    const page = buildPerson({ ...facts, person: { ...facts.person, doNotContact: true } });
    expect(page.doNotContact).toBe(true);
    expect(page.open.rows.every((r) => r.write == null)).toBe(true);
  });

  it("carries the community into every link", () => {
    const page = person("maya", {}, { community: "immunox" });
    expect(page.open.rows[0]!.href).toBe(`/orbit/opportunities/${notice("repair")}?community=immunox`);
    expect(page.open.rows[0]!.evidenceHref).toBe(`/orbit/opportunities/${notice("repair")}?community=immunox&evidence=${id("maya")}`);
    expect(page.ruledOut[0]!.href).toContain("?community=immunox");
  });

  it("shows someone the office wrote to by hand as not assessed, and never as a poor fit", () => {
    const rural = person("omar").open.rows.find((r) => r.title === "Reaching rural families with diabetes care")!;
    expect(rural).toMatchObject({ tier: "not_assessed", why: "Not assessed against this notice.", stateWord: "Asked" });
  });

  it("folds away what was snoozed or set aside, and what was ruled out with its reason", () => {
    expect(person("theo").put).toEqual([{ title: "Tissue-resident T cell memory", href: `/orbit/opportunities/${notice("memory")}`, stateWord: "Snoozed" }]);
    expect(person("sana").put.map((p) => p.stateWord)).toEqual(["Set aside"]);
    expect(maya.put).toEqual([]);
    expect(maya.ruledOut.map((r) => r.title)).toEqual(["Predicting diabetes onset in children", "New investigators in autoimmunity", "Cell therapy for refractory autoimmunity"]);
    expect(maya.ruledOut[1]!.reason).toBe("Early-stage investigators only, and an earlier R01-equivalent award is on record.");
    expect(person("maya", { ruledOut: [{ opportunityId: notice("cohort"), title: "A notice", reason: null }] }).ruledOut[0]!.reason).toBe("No reason on file.");
  });

  it("moves a conversation on a closed notice out of what is open", () => {
    const facts = fixturePersonFacts(id("maya"), { community: null, calendar: "ucsf" })!;
    const closed = buildPerson({ ...facts, noticeOf: (n) => (n === notice("tolerance") ? { ...facts.noticeOf(n)!, bucket: "closed" } : facts.noticeOf(n)) });
    expect(closed.open.rows.map((r) => r.title)).not.toContain("Immune tolerance in type 1 diabetes");
    expect(closed.put).toEqual([{ title: "Immune tolerance in type 1 diabetes", href: `/orbit/opportunities/${notice("tolerance")}`, stateWord: "Asked · notice closed" }]);
    // A notice the catalog no longer lists keeps the title Outreach has for it.
    const gone = buildPerson({ ...facts, noticeOf: (n) => (n === notice("tolerance") ? undefined : facts.noticeOf(n)) });
    expect(gone.put[0]).toMatchObject({ title: "Immune tolerance in type 1 diabetes", stateWord: "Asked · notice closed" });
  });

  it("says why nothing is listed", () => {
    expect(person("maya", { pairs: [] }).open.note).toBe("Nothing is open for Maya right now. Prospera reads each notice against the people most likely to suit it, so this does not mean nothing fits.");
    expect(person("maya", { matching: "not_set_up", pairs: [] }).open.note).toBe("Matching is not set up for this team, so Prospera has not read any notice against Maya’s record.");
    expect(person("maya", { matching: "unavailable", pairs: [] }).open.note).toBe("The assessments could not be read just now.");
  });

  it("lists the history with this office, newest first, each line with its notice", () => {
    expect(person("sana").history).toEqual([
      { key: "2026-12-19T17:00:00Z:0", head: "Dec 19 · Sana replied interested", title: "New investigators in autoimmunity", body: "Yes, this is close to what the lab is doing. Can we talk in January?" },
      { key: "2026-12-15T17:00:00Z:1", head: "Dec 15 · you sent", title: "New investigators in autoimmunity", body: "An R21 for new investigators in autoimmunity" },
    ]);
    expect(person("eli").history).toEqual([]);
    expect(person("eli", { history: null }).history).toBeNull();
  });

  it("lists the office's notes, newest first, and says whose each is", () => {
    const facts = fixturePersonFacts(id("maya"), { community: null, calendar: "ucsf" })!;
    const page = buildPerson({
      ...facts,
      notes: [...facts.notes!, { id: "n2", body: "Met at the retreat.", authorId: "someone-else", authorName: null, createdAt: "2026-12-20T10:00:00Z" }, { id: "n3", body: "Older.", authorId: "someone-else", authorName: "Fixtures colleague", createdAt: "2026-11-02T10:00:00Z" }],
    });
    expect(page.notes).toEqual([
      { id: "n2", body: "Met at the retreat.", by: "A teammate", on: "Dec 20", mine: false },
      { id: "00000000-0000-4000-8000-000000000601", body: "Prefers a short call to a long email. Mornings are best.", by: "You", on: "Dec 16", mine: true },
      { id: "n3", body: "Older.", by: "Fixtures colleague", on: "Nov 2", mine: false },
    ]);
    expect(facts.viewerId).toBe(FIXTURE_VIEWER.id);
    expect(buildPerson({ ...facts, notes: null }).notes).toBeNull();
  });

  it("lists the awards on record, most recent first, and says when there are more", () => {
    expect(maya.awards).toEqual({ rows: [{ title: "Regulatory T cells and beta cell survival", meta: "Last funded year on record 2027" }], more: null });
    const many = Array.from({ length: 11 }, (_, i) => ({ project: `R01AA00000${i}`, title: i === 3 ? null : `Award ${i}`, funder: "NIDDK", lastYear: i === 4 ? null : 2010 + i }));
    const page = person("maya", { awards: many });
    expect(page.awards!.rows).toHaveLength(AWARDS_SHOWN);
    expect(page.awards!.rows[0]).toEqual({ title: "Award 10", meta: "NIDDK · last funded year on record 2020" });
    expect(page.awards!.more).toBe("The 8 most recent of 11.");
    expect(page.meta).toContain("11 awards");
    const odd = person("maya", { awards: [many[3]!, many[4]!] });
    expect(odd.awards!.rows).toEqual([{ title: "R01AA000003", meta: "NIDDK · last funded year on record 2013" }, { title: "Award 4", meta: "NIDDK · no funded year on record" }]);
  });
});

describe("the award record", () => {
  it("reads one award from the rows of each year", () => {
    expect(coreProject("5R01DK123456-03")).toBe("R01DK123456");
    expect(coreProject("2R01DK123456-06A1")).toBe("R01DK123456");
    expect(coreProject(" r01dk123456 ")).toBe("R01DK123456");
    expect(coreProject("ZIA BC 011111")).toBe("ZIA BC 011111");
    const awards = awardsFrom([
      { project_num: "5R01DK123456-02", project_title: "An earlier title", ic_name: "NIDDK", fiscal_year: 2024 },
      { project_num: "5R01DK123456-03", project_title: "The title", ic_name: "NIDDK", fiscal_year: "2025" },
      { project_num: "1R21AI654321-01", project_title: null, ic_name: null, fiscal_year: 2022 },
      { project_num: "1R21AI654321-01A1", project_title: "Second", ic_name: "NIAID", fiscal_year: null },
      { project_num: null, project_title: "No number", ic_name: null, fiscal_year: 2020 },
    ]);
    expect(awards).toEqual([
      { project: "R01DK123456", title: "The title", funder: "NIDDK", lastYear: 2025 },
      { project: "R21AI654321", title: "Second", funder: null, lastYear: 2022 },
    ]);
  });
});
