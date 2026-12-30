import { describe, expect, it } from "vitest";
import { FIXTURE_EXTRAS } from "@/lib/orbit/fixtures/catalog";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { RUNUP_DAYS } from "@/lib/orbit/runup";
import { buildToday, ELIGIBILITY_REVIEW, type TodayFacts, type TodayMatch, type TodayNotice, type TodayPair, type TodayRow } from "@/lib/orbit/today";
import { GROUP_WORD, headlineOf, leadOf, NO_COUNTS, TODAY_GROUPS, totalOf } from "@/lib/orbit/today-words";

const id = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
const base = (): TodayFacts => fixtureTodayFacts({ community: null, includeLeads: false });
const page = (over: Partial<TodayFacts> = {}) => buildToday({ ...base(), ...over });
const row = (rows: readonly TodayRow[], rowId: string) => rows.find((r) => r.id === rowId)!;
const kinds = (rows: readonly TodayRow[]) => rows.map((r) => r.kind);

/** A match on the board, for the cases the invented story does not hold. */
const match = (noticeKey: string, personKey: string, over: Partial<TodayMatch>): TodayMatch => ({
  recipientId: `rec-${noticeKey}-${personKey}`,
  opportunityId: id(noticeKey),
  investigatorId: person(personKey).id,
  name: person(personKey).name,
  title: FIXTURE_NOTICES.find((n) => n.key === noticeKey)!.title,
  state: "ready",
  group: "now",
  addedAt: null,
  contactedAt: null,
  repliedAt: null,
  replyNote: null,
  lastSentAt: null,
  tier: "strong",
  ...over,
});
const pair = (noticeKey: string, personKey: string, over: Partial<TodayPair> = {}): TodayPair => ({ opportunityId: id(noticeKey), investigatorId: person(personKey).id, name: person(personKey).name, tier: "strong", state: "new", eligibility: { text: "Eligible", settled: true }, ...over });
/** The invented notices with one of them changed. */
const withNotice = (key: string, over: Partial<TodayNotice>): Map<string, TodayNotice> => {
  const notices = new Map(base().notices);
  notices.set(id(key), { ...notices.get(id(key))!, ...over });
  return notices;
};

describe("the invented day", () => {
  const p = page();

  it("lists what needs this person in the spec's order of groups", () => {
    expect(p.dateLine).toBe("Monday, December 21 · All communities");
    expect(p.rows.map((r) => r.group)).toEqual(["you", "you", "you", "dates", "dates", "quiet", "new", "facts"]);
    expect(kinds(p.rows)).toEqual(["write", "reply", "reply", "whom", "campus", "quiet", "new", "fact"]);
    expect(p.counts).toEqual({ you: 3, dates: 2, quiet: 1, new: 1, facts: 1 });
  });

  it("counts Waiting on you and No answer yet as the Outreach board counts Needs you today", () => {
    expect(p.counts.you + p.counts.quiet).toBe(p.needsYou);
    expect(p.needsYou).toBe(base().matches.filter((m) => m.group === "now").length);
  });

  it("links every row to its notice, and each new notice to its own", () => {
    for (const r of p.rows) {
      if (r.kind === "new") expect(r.subs.every((s) => s.href.startsWith("/orbit/opportunities/"))).toBe(true);
      else expect(r.notice?.href).toMatch(/^\/orbit\/opportunities\/[0-9a-f-]{36}$/);
    }
  });

  it("gives every row a figure, a headline and a line saying why it is here", () => {
    for (const r of p.rows) {
      expect(r.figure.value).not.toBe("");
      expect(r.figure.label).not.toBe("");
      expect(r.headline.endsWith(".") || r.headline.endsWith("?")).toBe(true);
      expect(r.why).toMatch(/^(Here|First) because /);
    }
  });

  it("gives a row one main action at most, and never a control that sends by itself", () => {
    for (const r of p.rows) {
      const actions = [r.main, r.second, ...r.quiet, ...r.subs.flatMap((s) => [s.main, s.second])].filter(Boolean);
      // Writing always goes through the composer, where the message is read before Send is pressed.
      expect(actions.every((a) => ["compose", "stage", "compare", "shortlist", "dismiss", "link"].includes(a!.do))).toBe(true);
    }
  });

  it("shows no score, percentage or probability, and never calls a silence quiet", () => {
    const text = JSON.stringify(p);
    expect(text).not.toMatch(/\d\s?%|\bscore|probab|confidence/i);
    expect(text).not.toMatch(/\bQuiet\b/);
    expect(Object.values(GROUP_WORD)).toEqual(["Waiting on you", "Dates", "No answer yet", "New", "Missing facts"]);
  });

  it("names the people and notices only by what is on file", () => {
    expect(row(p.rows, `quiet:${base().matches.find((m) => m.state === "sent_no_reply")!.recipientId}`).facts).toEqual(["NIH · NIDDK · R01", "Up to $400,000", "Sponsor date Jan 27 · 37 days · 22 working"]);
  });
});

describe("order inside a group", () => {
  it("puts the longest wait first, then the nearest date, and never asks about fit", () => {
    const matches = [
      match("therapy", "ines", { state: "replied_maybe", repliedAt: "2026-12-18", tier: "strong" }),
      match("cohort", "omar", { state: "replied_interested", repliedAt: "2026-12-14", tier: "moderate" }),
      // The same wait as the first, on a notice whose date is nearer.
      match("early", "theo", { state: "replied_interested", repliedAt: "2026-12-18", tier: null }),
    ];
    const p = page({ matches, pairs: [] });
    expect(p.rows.map((r) => r.headline)).toEqual([
      "Omar Bell is interested in Predicting diabetes onset in children.",
      "Theo Shah is interested in New investigators in autoimmunity.",
      "Inés Duarte has a question about Cell therapy for refractory autoimmunity.",
    ]);
    expect(p.rows[0]!.why).toBe("First because this has waited longest.");
    expect(p.rows[1]!.why).toBe("Here because Theo answered and is waiting on you.");
  });

  it("does not say a row is first for waiting longest when it only ties", () => {
    const p = page({ matches: [match("early", "theo", { state: "replied_maybe", repliedAt: "2026-12-18" }), match("cohort", "omar", { state: "replied_maybe", repliedAt: "2026-12-18" })], pairs: [] });
    expect(p.rows.every((r) => r.why.startsWith("Here because"))).toBe(true);
  });

  it("orders dates by the nearest date", () => {
    const p = page();
    const dates = p.rows.filter((r) => r.group === "dates");
    expect(dates.map((r) => r.kind)).toEqual(["whom", "campus"]);
  });
});

describe("a reply", () => {
  const p = page();
  const sana = row(p.rows, `reply:${base().matches.find((m) => m.state === "replied_interested")!.recipientId}`);

  it("says who answered, how, and how long they have waited", () => {
    expect(sana.over).toBe("Reply · Interested");
    expect(sana.headline).toBe("Sana Ellis is interested in New investigators in autoimmunity.");
    expect(sana.figure).toEqual({ value: "2", label: "Days waiting", warn: false });
    expect(sana.tier).toBe("close_fit");
  });

  it("opens the composer to reply, and offers the next stage beside it", () => {
    expect(sana.main).toEqual({ do: "compose", label: "Reply", opportunityId: id("early"), people: [person("sana").id] });
    expect(sana.second).toMatchObject({ do: "stage", label: "Mark developing", stage: "pursuing" });
    expect(sana.quiet).toEqual([{ do: "link", label: "Open the match", href: `/orbit/opportunities/${id("early")}?evidence=${person("sana").id}` }]);
  });

  it("shows what was recorded with the answer as a note, never as the person's own words", () => {
    expect(sana.note).toEqual({ text: "Yes, this is close to what the lab is doing. Can we talk in January?", by: "Recorded with Sana’s answer · Dec 19" });
    expect(sana.headline).not.toContain("“");
    expect(sana.body).toBeNull();
  });

  it("offers no suggested reply", () => {
    expect(JSON.stringify(p.rows.filter((r) => r.kind === "reply"))).not.toMatch(/suggest/i);
  });

  it("says a day was not recorded instead of inventing one", () => {
    const r = page({ matches: [match("early", "sana", { state: "replied_maybe", repliedAt: null })], pairs: [] }).rows[0]!;
    expect(r.figure).toEqual({ value: "–", label: "Day not recorded", warn: false });
    expect(r.note).toBeNull();
  });

  it("says an answer came today", () => {
    expect(page({ matches: [match("early", "sana", { state: "replied_maybe", repliedAt: `${FIXTURE_TODAY}T09:00:00Z` })], pairs: [] }).rows[0]!.figure).toEqual({ value: "Today", label: "Just in", warn: false });
  });

  it("stays after the office has replied, as it does in Outreach, and then asks for the stage", () => {
    const m = match("early", "sana", { state: "replied_interested", repliedAt: "2026-12-19T17:00:00Z", lastSentAt: "2026-12-20T18:00:00Z" });
    const r = page({ matches: [m], pairs: [] }).rows[0]!;
    expect(r.over).toBe("Replied · Interested");
    expect(r.body).toBe("You replied Dec 20. It stays here until it is marked developing, as it does in Outreach.");
    expect(r.main).toMatchObject({ do: "stage", label: "Mark developing" });
    expect(r.second).toMatchObject({ do: "compose", label: "Reply again" });
    expect(r.why).toBe("Here because Sana answered, and nothing has been recorded since your reply.");
  });

  it("closes a not-now once it has been answered, and says a later answer has to be recorded by hand for a question", () => {
    const notNow = page({ matches: [match("early", "sana", { state: "replied_not_now", repliedAt: "2026-12-19T17:00:00Z", lastSentAt: "2026-12-20T18:00:00Z" })], pairs: [] }).rows[0]!;
    expect(notNow.headline).toBe("Sana Ellis said not now about New investigators in autoimmunity.");
    expect(notNow.main).toMatchObject({ do: "stage", label: "Close for this round", stage: "closed" });
    const question = page({ matches: [match("early", "sana", { state: "replied_maybe", repliedAt: "2026-12-19T17:00:00Z", lastSentAt: "2026-12-20T18:00:00Z" })], pairs: [] }).rows[0]!;
    expect(question.body).toBe("You replied Dec 20. An answer that comes by email has to be recorded by hand.");
    expect(question.main).toMatchObject({ do: "compose", label: "Reply again" });
    expect(question.second).toBeNull();
  });
});

describe("an answer from someone who found the notice by searching", () => {
  // Nobody is in range for the rural notice. Maya found it by searching from her own page and said she is interested (plan PR 10's done-when).
  const asked = match("rural", "maya", { state: "replied_interested", group: "now", repliedAt: `${FIXTURE_TODAY}T15:00:00Z`, addedAt: `${FIXTURE_TODAY}T15:00:00Z`, tier: null, bySearch: true });
  const p = buildToday({ ...base(), matches: [...base().matches, asked] });
  const r = row(p.rows, `reply:${asked.recipientId}`);

  it("is on Today, under what needs you, and says it was found by searching", () => {
    expect(r.group).toBe("you");
    expect(r.over).toBe("Reply · Interested · Found by searching");
    expect(r.headline).toBe("Maya Chen is interested in Reaching rural families with diabetes care.");
    expect(r.why).toBe("Here because Maya found this by searching from their own page and said they are interested. Nobody had written to them about it.");
  });

  it("offers to write a first message, since there is none to reply to", () => {
    expect(r.main).toEqual({ do: "compose", label: "Write to Maya", opportunityId: id("rural"), people: [person("maya").id] });
    expect(r.note).toBeNull();
  });

  it("reads as a reply again once the office has written", () => {
    const later = buildToday({ ...base(), matches: [...base().matches, { ...asked, lastSentAt: `${FIXTURE_TODAY}T18:00:00Z` }] });
    const again = row(later.rows, `reply:${asked.recipientId}`);
    expect(again.over).toBe("Replied · Interested · Found by searching");
  });

  it("is one of the invented day's looking aids", () => {
    const aided = buildToday(fixtureTodayFacts({ community: null, includeLeads: false, searched: true }));
    expect(aided.rows.some((x) => x.over === "Reply · Interested · Found by searching")).toBe(true);
    expect(page().rows.some((x) => x.over.includes("Found by searching"))).toBe(false);
  });
});

describe("ready to write", () => {
  const p = page();
  const maya = p.rows.find((r) => r.kind === "write")!;

  it("says nothing has gone out, and opens the composer", () => {
    expect(maya.over).toBe("Ready to write");
    expect(maya.headline).toBe("Maya Chen is shortlisted for Tissue-resident T cell memory, and nothing has gone out.");
    expect(maya.figure).toEqual({ value: "3", label: "Days shortlisted", warn: false });
    expect(maya.main).toEqual({ do: "compose", label: "Write to Maya", opportunityId: id("memory"), people: [person("maya").id] });
    expect(maya.second).toBeNull();
  });

  it("says what to check first when eligibility is not settled", () => {
    expect(maya.body).toBe("Check first. The assessment could not settle eligibility: society membership is not on file.");
    const settled = page({ pairs: base().pairs.map((x) => ({ ...x, eligibility: { text: "Eligible", settled: true } })) }).rows.find((r) => r.kind === "write")!;
    expect(settled.body).toBeNull();
  });
});

describe("an address that failed", () => {
  it("says the message did not arrive, and links to where an address is kept when that screen exists", () => {
    const m = match("early", "sana", { state: "bounced", contactedAt: "2026-12-18" });
    const off = page({ matches: [m], pairs: [] }).rows[0]!;
    expect(off.over).toBe("Address failed");
    expect(off.headline).toBe("The message to Sana Ellis about New investigators in autoimmunity did not arrive.");
    expect(off.why).toBe("Here because the message bounced, so nobody has been asked.");
    expect(off.main).toBeNull();
    const on = page({ matches: [m], pairs: [], classic: true }).rows[0]!;
    expect(on.main).toEqual({ do: "link", label: "Find an address", href: `/investigators/${person("sana").id}` });
  });
});

describe("no answer yet", () => {
  const p = page();
  const omar = p.rows.find((r) => r.kind === "quiet")!;

  it("counts the days from the message, and says the rule that placed it", () => {
    expect(omar.over).toBe("No answer yet");
    expect(omar.figure).toEqual({ value: "11", label: "Days without an answer", warn: false });
    expect(omar.headline).toBe("Omar Bell has not answered about Predicting diabetes onset in children.");
    expect(omar.body).toBe("Asked on Dec 10. The application is due Jan 27, 37 days from now.");
    expect(omar.why).toBe("Here because the team waits 10 days for an answer, and 11 have passed.");
  });

  it("nudges through the composer, and can let the match go", () => {
    expect(omar.main).toEqual({ do: "compose", label: "Nudge Omar", opportunityId: id("cohort"), people: [person("omar").id] });
    expect(omar.second).toMatchObject({ do: "stage", label: "Let it go", stage: "closed" });
  });

  it("does not imply Prospera reads the mailbox", () => {
    expect(JSON.stringify(p)).not.toMatch(/has not replied to|no reply in|inbox|mailbox/i);
  });
});

describe("whom to ask", () => {
  const p = page();
  const repair = row(p.rows, `whom:${id("repair")}`);

  it("appears for an internal deadline however near it is, since that date is the office's own", () => {
    expect(repair.over).toBe("Internal deadline · One per institution");
    expect(repair.overWarn).toBe(true);
    expect(repair.figure).toEqual({ value: "8", label: "Calendar days · 4 working", warn: true });
    expect(repair.headline).toBe("Decide whom to ask about Islet repair after autoimmune injury.");
    expect(repair.body).toBe("Three people are in range and none has been asked. UCSF’s Limited Submission Program chooses who goes forward. Internal applications are due Dec 29, and the letter of intent is due to the sponsor Jan 19.");
  });

  it("writes its reason from the run-up it was placed by, and says usually", () => {
    expect(repair.why).toBe(`Here because this kind of application usually takes ${RUNUP_DAYS.letter} working days, and 4 remain.`);
  });

  it("compares in the row, asks through the composer, and can set the notice aside for the team", () => {
    expect(repair.main).toEqual({ do: "compare", label: "Compare the three", opportunityId: id("repair") });
    expect(repair.second).toMatchObject({ do: "compose", label: "Ask all three", opportunityId: id("repair") });
    expect((repair.second as { people: string[] }).people).toHaveLength(3);
    expect(repair.quiet[0]).toMatchObject({ do: "dismiss", label: "Not pursuing" });
  });

  it("never proposes an internal deadline: the one shown is the one the program gave", () => {
    const none = page({ notices: withNotice("repair", { check: null, overlay: null }) });
    expect(none.rows.find((r) => r.id === `whom:${id("repair")}`)).toBeUndefined();
    expect(JSON.stringify(none)).not.toMatch(/Internal applications are due/);
  });

  it("goes once somebody has been asked", () => {
    const asked = page({ pairs: base().pairs.map((x) => (x.opportunityId === id("repair") && x.investigatorId === person("maya").id ? { ...x, state: "asked" as const } : x)) });
    expect(asked.rows.find((r) => r.kind === "whom")).toBeUndefined();
  });

  it("is raised from ten weeks out, while there is still room to ask", () => {
    // The tolerance R01 is 57 days off: 35 working days against the usual 30. With nobody asked it is listed, without the date color.
    const p2 = page({ matches: [], since: null, pairs: base().pairs.filter((x) => x.opportunityId === id("tolerance")).map((x) => ({ ...x, state: "new" as const })) });
    const r = p2.rows.find((x) => x.kind === "whom")!;
    expect(r.id).toBe(`whom:${id("tolerance")}`);
    expect(r.figure).toEqual({ value: "57", label: "Calendar days · 35 working", warn: false });
    expect(r.why).toBe("Here because the sponsor’s date is 57 days away and nobody has been asked. A new ask is not started inside the last 30 days.");
  });

  it("is not raised for a sponsor's date inside thirty days, which is marked on the strip instead", () => {
    const due = "2027-01-12";
    const tolerance = base().notices.get(id("tolerance"))!;
    const p2 = page({ matches: [], since: null, notices: withNotice("tolerance", { notice: { ...tolerance.notice, due } }), pairs: base().pairs.filter((x) => x.opportunityId === id("tolerance")).map((x) => ({ ...x, state: "new" as const })) });
    expect(p2.rows.find((x) => x.kind === "whom")).toBeUndefined();
    expect(p2.counts.dates).toBe(0);
    expect(p2.dates.find((d) => d.id === `sponsor:${id("tolerance")}`)).toMatchObject({ day: 22, tight: true, sub: "Jan 12 · Nobody asked" });
  });

  it("marks nothing on the strip once somebody has been asked", () => {
    const due = "2027-01-12";
    const tolerance = base().notices.get(id("tolerance"))!;
    const p2 = page({ notices: withNotice("tolerance", { notice: { ...tolerance.notice, due } }) });
    expect(p2.dates.find((d) => d.id === `sponsor:${id("tolerance")}`)).toMatchObject({ sub: "Jan 12 · Application" });
    expect(p2.dates.some((d) => d.tight)).toBe(false);
  });

  it("is not raised beyond the ten weeks the strip shows", () => {
    const tolerance = base().notices.get(id("tolerance"))!;
    const p2 = page({ matches: [], since: null, notices: withNotice("tolerance", { notice: { ...tolerance.notice, due: "2027-03-15" } }), pairs: base().pairs.filter((x) => x.opportunityId === id("tolerance")).map((x) => ({ ...x, state: "new" as const })) });
    expect(p2.rows.find((x) => x.kind === "whom")).toBeUndefined();
    expect(p2.dates.some((d) => d.tight)).toBe(false);
  });

  it("leaves a notice that has just joined the queue under New until its date presses", () => {
    const fresh = withNotice("tolerance", { fresh: true });
    const p2 = page({ matches: [], notices: fresh, pairs: base().pairs.filter((x) => x.opportunityId === id("tolerance")).map((x) => ({ ...x, state: "new" as const })) });
    expect(p2.rows.find((x) => x.kind === "whom")).toBeUndefined();
    expect(p2.rows.find((x) => x.kind === "new")!.subs.map((x) => x.id)).toContain(id("tolerance"));
  });

  it("works to the sponsor's date where campus has none, and says so", () => {
    // The cohort R01: 22 working days against the usual 30, with nobody asked.
    const p2 = page({ matches: [], pairs: [pair("cohort", "omar", { tier: "moderate" })] });
    const r = p2.rows.find((x) => x.kind === "whom")!;
    expect(r.over).toBe("Sponsor date · Nobody asked yet");
    expect(r.figure).toEqual({ value: "37", label: "Calendar days · 22 working", warn: true });
    expect(r.body).toBe("One person is in range and none has been asked.");
    expect(r.why).toBe("Here because this kind of application usually takes 30 working days, and 22 remain.");
    expect(r.main).toMatchObject({ label: "See why Omar" });
    expect(r.second).toMatchObject({ label: "Ask Omar" });
  });

  it("leaves out people who were set aside or snoozed", () => {
    const p2 = page({ matches: [], pairs: [pair("cohort", "omar", { state: "set_aside" }), pair("cohort", "ines", { state: "snoozed" })] });
    expect(p2.rows).toEqual([]);
  });
});

describe("ask about campus", () => {
  const p = page();
  const spatial = row(p.rows, `campus:${id("spatial")}`);

  it("asks whether campus is running a selection when the notice's own words read as a limit", () => {
    expect(spatial.over).toBe("May be a limited submission");
    expect(spatial.headline).toBe("Is campus running a selection for Spatial maps of inflamed tissue?");
    // Sixty-four working days is past the longest usual run-up, so the figure does not take the date color.
    expect(spatial.figure).toEqual({ value: "99", label: "Calendar days to the sponsor date · 64 working", warn: false });
    expect(spatial.why).toBe("Here because the notice’s own words read as a limit for each institution, and nothing about the campus process is on file.");
  });

  it("carries the campus block's own controls, which ask and record in place", () => {
    expect(spatial.main).toBeNull();
    expect(spatial.campus?.opportunityId).toBe(id("spatial"));
    expect(spatial.campus?.payload.block?.canAsk).toBe(true);
    expect(spatial.campus?.payload.ask?.subject).toBeTruthy();
    expect(spatial.quiet).toEqual([{ do: "link", label: "See the 2 people", href: `/orbit/opportunities/${id("spatial")}` }]);
  });

  it("is not raised from the notice's words where that reading is switched off", () => {
    const off = page({ notices: withNotice("spatial", { finding: null }) });
    expect(off.rows.find((r) => r.kind === "campus")).toBeUndefined();
  });

  it("is raised from a published campus record that gives no date", () => {
    const listed = page({ notices: withNotice("therapy", { overlay: { internalDue: null, cap: 2, listUrl: null }, fresh: false }) });
    const r = row(listed.rows, `campus:${id("therapy")}`);
    expect(r.over).toBe("Limited submission · two go forward");
    expect(r.why).toBe("Here because the internal deadline comes before the sponsor’s, and nothing about it is on file.");
  });

  it("moves to In motion once the program has been asked, with how long", () => {
    const asked = page({ notices: withNotice("spatial", { check: { state: "asked", reportedDue: null, note: null, updatedBy: "someone", updatedByName: null, updatedAt: "2026-12-18T17:00:00Z" } }) });
    expect(asked.rows.find((r) => r.kind === "campus")).toBeUndefined();
    expect(asked.motion.find((m) => m.id === `campus:${id("spatial")}`)).toEqual({ id: `campus:${id("spatial")}`, who: "Limited Submission Program", notice: { title: "Spatial maps of inflamed tissue", href: `/orbit/opportunities/${id("spatial")}` }, text: "Spatial maps of inflamed tissue. Asked about the internal deadline.", wait: "Waiting on the program, 3 days", href: `/orbit/opportunities/${id("spatial")}`, action: "Record what they said" });
  });

  it("leaves nobody to decide on once a campus team is selected, under Dates or under New", () => {
    const selected = { state: "selected" as const, reportedDue: null, note: null, updatedBy: "someone", updatedByName: null, updatedAt: "2026-12-18T17:00:00Z" };
    for (const fresh of [true, false]) {
      const p2 = page({ notices: withNotice("spatial", { check: selected, fresh }) });
      expect(p2.rows.some((r) => r.id.endsWith(id("spatial")) || r.subs.some((s) => s.id === id("spatial")))).toBe(false);
    }
  });

  it("is not raised for a notice with nobody in range", () => {
    const nobody = page({ pairs: base().pairs.filter((x) => x.opportunityId !== id("spatial")) });
    expect(nobody.rows.find((r) => r.kind === "campus")).toBeUndefined();
  });
});

describe("new", () => {
  const p = page();
  const fresh = p.rows.find((r) => r.kind === "new")!;

  it("lists the notices that joined the queue since the last visit, with who they reach", () => {
    expect(fresh.figure).toEqual({ value: "1", label: "New since Dec 18", warn: false });
    expect(fresh.headline).toBe("One new opportunity reaches people in your communities.");
    expect(fresh.notice).toBeNull();
    expect(fresh.subs).toHaveLength(1);
    expect(fresh.subs[0]).toMatchObject({ title: "Cell therapy for refractory autoimmunity", names: "Inés Duarte.", tier: "close_fit" });
    expect(fresh.why).toBe("Here because it joined the queue since Dec 18, and no date on it presses yet.");
  });

  it("offers Shortlist and Not for us on each", () => {
    expect(fresh.subs[0]!.main).toEqual({ do: "shortlist", label: "Shortlist Inés", opportunityId: id("therapy"), people: [person("ines").id], said: "Shortlisted Inés Duarte for Cell therapy for refractory autoimmunity." });
    expect(fresh.subs[0]!.second).toMatchObject({ do: "dismiss", label: "Not for us", people: [person("ines").id] });
  });

  it("keeps possible leads out unless the person turned them on", () => {
    const leads = buildToday(fixtureTodayFacts({ community: null, includeLeads: true })).rows.find((r) => r.kind === "new")!;
    expect(leads.subs[0]!.names).toBe("Inés Duarte, Omar Bell.");
    expect(leads.subs[0]!.main.label).toBe("Shortlist both");
    expect(fresh.subs[0]!.names).not.toContain("Omar");
  });

  it("words several, and names the window", () => {
    const two = page({ since: "Overnight", notices: withNotice("tolerance", { fresh: true }), matches: [], pairs: [pair("therapy", "ines"), pair("tolerance", "theo"), pair("tolerance", "eli", { tier: "moderate" })] });
    const r = two.rows.find((x) => x.kind === "new")!;
    expect(r.figure.label).toBe("New overnight");
    expect(r.headline).toBe("Two new opportunities reach people in your communities.");
    expect(r.subs.map((s) => s.title)).toEqual(["Immune tolerance in type 1 diabetes", "Cell therapy for refractory autoimmunity"]);
    expect(r.subs[0]!.main.label).toBe("Shortlist both");
    expect(r.why).toBe("Here because they joined the queue overnight, and no date on them presses yet.");
  });

  it("is left out when the window could not be read, and when everyone on a new notice is already decided", () => {
    expect(page({ since: null }).rows.find((r) => r.kind === "new")).toBeUndefined();
    const decided = page({ pairs: base().pairs.map((x) => (x.opportunityId === id("therapy") ? { ...x, state: "shortlisted" as const } : x)) });
    expect(decided.rows.find((r) => r.kind === "new")).toBeUndefined();
  });

  it("does not list a new notice twice when its date already presses", () => {
    const both = page({ notices: withNotice("repair", { fresh: true }) });
    expect(both.rows.find((r) => r.id === `whom:${id("repair")}`)).toBeDefined();
    expect(both.rows.find((r) => r.kind === "new")!.subs.map((s) => s.id)).toEqual([id("therapy")]);
  });
});

describe("a missing fact", () => {
  const p = page();
  const fact = p.rows.find((r) => r.kind === "fact")!;

  it("is raised for a shortlisted match whose eligibility the assessment could not settle", () => {
    expect(fact.over).toBe("Missing fact");
    expect(fact.figure).toEqual({ value: "1", label: "Match held up", warn: false });
    expect(fact.headline).toBe("Is Maya Chen eligible for Tissue-resident T cell memory?");
    expect(fact.body).toBe("The assessment could not settle it: society membership is not on file. Nothing on file answers it.");
    expect(fact.why).toBe("Here because it holds up one match. Maya is shortlisted and has not been asked.");
    expect(fact.tier).toBe("worth_checking");
  });

  it("opens the match, and records nothing from this row", () => {
    expect(fact.main).toEqual({ do: "link", label: "Open the match", href: `/orbit/opportunities/${id("memory")}?evidence=${person("maya").id}` });
    expect(fact.second).toBeNull();
    expect(fact.quiet).toEqual([]);
    expect(page({ classic: true }).rows.find((r) => r.kind === "fact")!.quiet).toEqual([{ do: "link", label: "Eligibility review", href: ELIGIBILITY_REVIEW }]);
  });

  it("is not raised for a match nobody is about to ask, for a possible lead, or once the person has been asked", () => {
    // The tolerance notice: Eli's appointment is not on file, and he is not shortlisted.
    expect(p.rows.filter((r) => r.kind === "fact")).toHaveLength(1);
    const lead = page({ pairs: base().pairs.map((x) => (x.opportunityId === id("memory") && x.investigatorId === person("maya").id ? { ...x, tier: "exploratory" as const } : x)) });
    expect(lead.rows.find((r) => r.kind === "fact")).toBeUndefined();
    const asked = page({ pairs: base().pairs.map((x) => (x.opportunityId === id("memory") && x.investigatorId === person("maya").id ? { ...x, state: "asked" as const } : x)) });
    expect(asked.rows.find((r) => r.kind === "fact")).toBeUndefined();
  });

  it("is not raised where the assessment's eligibility was not read", () => {
    const unread = page({ pairs: base().pairs.map((x) => ({ ...x, eligibility: null })) });
    expect(unread.rows.find((r) => r.kind === "fact")).toBeUndefined();
  });
});

describe("in motion", () => {
  it("lists what is waiting on someone else, longest first, with how long", () => {
    const p = page();
    expect(p.motion.map((m) => [m.who, m.wait])).toEqual([
      ["Maya Chen", "Waiting on Maya, 4 days"],
      ["Omar Bell", "Waiting on Omar, 3 days"],
    ]);
    expect(p.motion[0]!.text).toBe("Immune tolerance in type 1 diabetes. Asked.");
    expect(p.motion[0]!.href).toBe(`/orbit/opportunities/${id("tolerance")}?evidence=${person("maya").id}`);
  });

  it("names a notice the catalog no longer lists by the title the board has", () => {
    const gone = page({ notices: new Map(), matches: [match("early", "sana", { state: "sent_waiting", group: "waiting", contactedAt: FIXTURE_TODAY })], pairs: [] });
    expect(gone.motion[0]).toMatchObject({ text: "New investigators in autoimmunity. Asked.", wait: "Waiting on Sana, since today" });
  });
});

describe("the dates for the approach", () => {
  const p = page();

  it("lists the sponsor date and the internal deadline of every notice with someone on it, nearest first", () => {
    expect(p.dates.slice(0, 3).map((d) => [d.day, d.kind, d.sub])).toEqual([
      [8, "internal", "Dec 29 · Internal deadline"],
      [29, "sponsor", "Jan 19 · Letter"],
      [37, "sponsor", "Jan 27 · Application"],
    ]);
    expect(p.dates.every((d) => d.href.startsWith("/orbit/opportunities/"))).toBe(true);
  });

  it("leaves out a notice nobody is in range for", () => {
    expect(p.dates.find((d) => d.title === "Beta cell stress and resilience")).toBeUndefined();
  });

  it("shows an internal deadline only where the program gave one", () => {
    expect(p.dates.filter((d) => d.kind === "internal")).toHaveLength(1);
  });
});

describe("where outreach stands on each date of the approach", () => {
  const p = page();
  const dateOf = (dates: typeof p.dates, key: string, kind: "sponsor" | "internal" = "sponsor") => dates.find((d) => d.id === `${kind}:${id(key)}`)!;
  /** The invented day with one notice's people and board rows replaced. */
  const withPeople = (key: string, pairs: TodayPair[], matches: TodayMatch[] = []) => page({ since: null, pairs: [...base().pairs.filter((x) => x.opportunityId !== id(key)), ...pairs], matches: [...base().matches.filter((m) => m.opportunityId !== id(key)), ...matches] });

  it("says how far anyone on the notice has got, in the invented day's own story", () => {
    expect(p.dates.map((d) => [d.sub, d.stage, d.standing, d.waiting ?? false])).toEqual([
      ["Dec 29 · Internal deadline", "none", "3 in range · nobody asked", false],
      ["Jan 19 · Letter", "none", "3 in range · nobody asked", false],
      ["Jan 27 · Application", "asked", "No answer yet from Omar Bell · asked 11 days ago", true],
      ["Feb 9 · Application", "answered", "Sana Ellis is interested", true],
      ["Feb 16 · Application", "asked", "Waiting on Maya Chen · asked 4 days ago", false],
      ["Mar 12 · Application", "none", "1 in range · nobody asked", false],
      ["Mar 19 · Application", "asked", "Waiting on Omar Bell · asked 3 days ago", false],
      ["Mar 30 · Letter", "answered", "Theo Shah has a question", true],
      ["Apr 14 · Application", "none", "1 in range · nobody asked", false],
    ]);
  });

  it("takes the furthest anyone has got: developing before an answer, an answer before a message sent", () => {
    const developing = withPeople("tolerance", [pair("tolerance", "maya", { state: "developing" }), pair("tolerance", "eli", { state: "interested" }), pair("tolerance", "sana")]);
    expect(dateOf(developing.dates, "tolerance")).toMatchObject({ stage: "developing", standing: "Maya Chen is developing it" });
    const several = withPeople("tolerance", [pair("tolerance", "maya", { state: "submitted" }), pair("tolerance", "eli", { state: "developing" })]);
    expect(dateOf(several.dates, "tolerance").standing).toBe("Two people are developing it");
    const answered = withPeople("tolerance", [pair("tolerance", "maya", { state: "asked" }), pair("tolerance", "eli", { state: "question" }), pair("tolerance", "sana")]);
    expect(dateOf(answered.dates, "tolerance")).toMatchObject({ stage: "answered", standing: "Eli Navarro has a question" });
    const asked = withPeople("tolerance", [pair("tolerance", "maya", { state: "asked" }), pair("tolerance", "sana")]);
    expect(dateOf(asked.dates, "tolerance")).toMatchObject({ stage: "asked", standing: "Maya Chen has been asked" });
    const none = withPeople("tolerance", [pair("tolerance", "maya"), pair("tolerance", "sana", { state: "shortlisted" })]);
    expect(dateOf(none.dates, "tolerance")).toMatchObject({ stage: "none", standing: "2 in range · nobody asked" });
  });

  it("says the keenest answer, and that it waits on the office until it is replied to", () => {
    const keen = withPeople("tolerance", [pair("tolerance", "maya", { state: "not_now" }), pair("tolerance", "eli", { state: "interested" })], [match("tolerance", "eli", { state: "replied_interested", group: "now" })]);
    expect(dateOf(keen.dates, "tolerance")).toMatchObject({ stage: "answered", standing: "Eli Navarro is interested", waiting: true });
    const notNow = withPeople("tolerance", [pair("tolerance", "maya", { state: "not_now" })]);
    expect(dateOf(notNow.dates, "tolerance")).toMatchObject({ standing: "Maya Chen said not now" });
    expect(dateOf(notNow.dates, "tolerance").waiting).toBeUndefined();
  });

  it("says a silence past the reply window and a failed address, which wait on the office too", () => {
    const quiet = withPeople("tolerance", [pair("tolerance", "maya", { state: "asked" })], [match("tolerance", "maya", { state: "sent_no_reply", group: "now", contactedAt: "2026-12-09T17:00:00Z" })]);
    expect(dateOf(quiet.dates, "tolerance")).toMatchObject({ stage: "asked", standing: "No answer yet from Maya Chen · asked 12 days ago", waiting: true });
    const bounced = withPeople("tolerance", [pair("tolerance", "maya", { state: "address_failed" })], [match("tolerance", "maya", { state: "bounced", group: "now", contactedAt: "2026-12-20T17:00:00Z" })]);
    expect(dateOf(bounced.dates, "tolerance")).toMatchObject({ stage: "asked", standing: "The message to Maya Chen did not arrive", waiting: true });
  });

  it("counts someone on the board and in range once", () => {
    const both = withPeople("tolerance", [pair("tolerance", "maya", { state: "shortlisted" }), pair("tolerance", "sana")], [match("tolerance", "maya", { state: "ready", group: "now" })]);
    expect(dateOf(both.dates, "tolerance").standing).toBe("2 in range · nobody asked");
  });

  it("gives a sponsor's date its last day to ask, thirty days before, and none where the office works to an internal deadline", () => {
    expect(dateOf(p.dates, "tolerance")).toMatchObject({ day: 57, askBy: 27 });
    expect(dateOf(p.dates, "cohort")).toMatchObject({ day: 37, askBy: 7 });
    // The repair notice has an internal deadline that is still ahead, so neither of its dates has a day of its own to ask by.
    expect(dateOf(p.dates, "repair", "internal")).toMatchObject({ day: 8, askBy: null });
    expect(dateOf(p.dates, "repair")).toMatchObject({ day: 29, askBy: null });
    expect(dateOf(p.dates, "repair").tight).toBeUndefined();
  });

  it("draws apart every sponsor's date inside thirty days with nobody asked, and no date with someone asked", () => {
    const due = "2027-01-12";
    const tolerance = base().notices.get(id("tolerance"))!;
    const near = withNotice("tolerance", { notice: { ...tolerance.notice, due } });
    const unasked = page({ matches: [], since: null, notices: near, pairs: [pair("tolerance", "maya")] });
    expect(dateOf(unasked.dates, "tolerance")).toMatchObject({ askBy: -8, tight: true, stage: "none" });
    // Someone shortlisted and not yet written to has not been asked.
    const shortlisted = page({ since: null, notices: near, pairs: [], matches: [match("tolerance", "maya", { state: "ready", group: "now" })] });
    expect(dateOf(shortlisted.dates, "tolerance")).toMatchObject({ tight: true, standing: "1 in range · nobody asked" });
    const asked = page({ since: null, notices: near, pairs: [pair("tolerance", "maya", { state: "asked" })], matches: [] });
    expect(dateOf(asked.dates, "tolerance").tight).toBeUndefined();
  });

  it("counts the working days left, and says where the usual run-up no longer fits", () => {
    // The cohort R01 is 37 days off: 22 working days against the usual 30.
    expect(dateOf(p.dates, "cohort")).toMatchObject({ working: 22, short: "8 working days short of the usual 30" });
    // The tolerance R01 has 35 working days, which fits.
    expect(dateOf(p.dates, "tolerance")).toMatchObject({ working: 35 });
    expect(dateOf(p.dates, "tolerance").short).toBeUndefined();
    expect(dateOf(p.dates, "repair", "internal")).toMatchObject({ working: 4 });
    expect(dateOf(p.dates, "repair", "internal").short).toBeUndefined();
  });

  it("carries the start of the notice's facts line and the closest fit among its people", () => {
    expect(dateOf(p.dates, "tolerance")).toMatchObject({ facts: ["NIH · NIDDK · R01", "Up to $500,000"], tier: "close_fit" });
    expect(dateOf(p.dates, "repair")).toMatchObject({ facts: ["Alder Research Foundation · Discovery award", "Up to $250,000"], tier: "worth_checking" });
    const lead = withPeople("tolerance", [pair("tolerance", "maya", { tier: "exploratory" })]);
    expect(dateOf(lead.dates, "tolerance").tier).toBe("possible_lead");
    // No date is repeated in the facts, since the strip says the date itself.
    expect(p.dates.every((d) => d.facts.every((f) => !/working|Sponsor date|Internal deadline/.test(f)))).toBe(true);
  });
});

describe("an empty day", () => {
  const p = page({ matches: [], pairs: [] });

  it("has no rows, and says so", () => {
    expect(p.rows).toEqual([]);
    expect(p.counts).toEqual(NO_COUNTS);
    expect(p.motion).toEqual([]);
    expect(p.dates).toEqual([]);
    expect(headlineOf(totalOf(p.counts))).toBe("Nothing needs you right now.");
    expect(leadOf(p.counts, p.motion.length)).toBe("Nothing is in motion either.");
  });
});

describe("what could not be read", () => {
  it("says matching is not set up under the legacy engine, and guesses nothing", () => {
    const p = page({ matching: "not_set_up", pairs: [] });
    expect(p.notes).toEqual(["Matching is not set up for this team, so no dates, new notices or missing facts are listed."]);
    expect(p.rows.every((r) => r.group === "you" || r.group === "quiet")).toBe(true);
  });

  it("says when the assessments or the Outreach records could not be read", () => {
    expect(page({ matching: "unavailable" }).notes).toEqual(["The assessments could not be read just now, so dates, new notices and missing facts may be missing."]);
    expect(page({ board: false, matches: [] }).notes).toEqual(["The Outreach records could not be read just now, so nobody who is waiting is listed."]);
  });
});

describe("a chosen community", () => {
  it("names it, lists only its people, and keeps it on every link", () => {
    const p = buildToday(fixtureTodayFacts({ community: "immunox", includeLeads: false }));
    expect(p.dateLine).toBe("Monday, December 21 · ImmunoX");
    // Theo and Omar are not in ImmunoX.
    expect(JSON.stringify(p.rows)).not.toContain("Theo Shah");
    expect(JSON.stringify(p.rows)).not.toContain("Omar Bell");
    expect(p.counts.you + p.counts.quiet).toBe(p.needsYou);
    for (const r of p.rows) if (r.notice) expect(r.notice.href).toContain("community=immunox");
    const fresh = p.rows.find((r) => r.kind === "new")!;
    expect(fresh.headline).toBe("One new opportunity reaches people in ImmunoX.");
  });
});

describe("the words under the date", () => {
  it("counts the things, and an empty day says so", () => {
    expect(headlineOf(0)).toBe("Nothing needs you right now.");
    expect(headlineOf(1)).toBe("One thing needs you today.");
    expect(headlineOf(7)).toBe("Seven things need you today.");
    expect(headlineOf(23)).toBe("23 things need you today.");
  });

  it("says who is waiting and which dates press", () => {
    expect(leadOf({ ...NO_COUNTS, you: 2, dates: 1 }, 0)).toBe("Two people are waiting on you. One date needs attention.");
    expect(leadOf({ ...NO_COUNTS, you: 1 }, 0)).toBe("One person is waiting on you.");
    expect(leadOf({ ...NO_COUNTS, dates: 3 }, 0)).toBe("Three dates need attention.");
    expect(leadOf({ ...NO_COUNTS, quiet: 1 }, 2)).toBe("Nobody is waiting on you, and no date you control is close.");
    expect(leadOf(NO_COUNTS, 2)).toBe("Everything in motion is waiting on someone else.");
  });

  it("keeps the groups in the spec's order", () => {
    expect([...TODAY_GROUPS]).toEqual(["you", "dates", "quiet", "new", "facts"]);
  });
});

describe("open and forecasted, under Dates", () => {
  const extras = buildToday(fixtureTodayFacts({ community: null, includeLeads: false, extras: true }));
  const dates = extras.rows.filter((r) => r.group === "dates");

  it("says which each notice is, and on no other row", () => {
    expect(dates.map((r) => [r.kind, r.status])).toEqual([["whom", "open"], ["campus", "open"], ["whom", "forecast"]]);
    expect(extras.rows.filter((r) => r.group !== "dates").every((r) => r.status === null)).toBe(true);
  });

  it("lists the forecasts after the open notices, whatever their dates", () => {
    // The forecast's estimated date is 63 days off and the open campus question's is 99: the open one still comes first.
    const forecast = dates[2]!;
    expect(forecast.id).toBe(`whom:${FIXTURE_EXTRAS.forecast.id}`);
    expect(forecast.over).toBe("Estimated sponsor date · Nobody asked yet");
    expect(forecast.figure).toEqual({ value: "63", label: "Calendar days · 39 working", warn: false });
    expect(forecast.why).toBe("Here because the sponsor’s estimated date is 63 days away and nobody has been asked. A new ask is not started inside the last 30 days.");
  });

  it("marks the date that is too near on the strip, and raises nothing for it", () => {
    expect(extras.rows.find((r) => r.id.endsWith(FIXTURE_EXTRAS.short.id))).toBeUndefined();
    expect(extras.dates.filter((d) => d.tight).map((d) => [d.title, d.day, d.sub])).toEqual([["Rapid pilots in islet autoimmunity", 21, "Jan 11 · Nobody asked"]]);
  });
});

describe("NIH parent announcements", () => {
  const extras = buildToday(fixtureTodayFacts({ community: null, includeLeads: false, extras: true }));

  it("lists each by its next date, the undated last, and counts none of them as needing anyone", () => {
    expect(extras.parents.map((p) => [p.code, p.when, p.day])).toEqual([["R01", "Feb 5", 46], ["R01", "Feb 5", 46], ["P01", "Feb 12", 53], ["R21", "Feb 16", 57], ["R03", "Feb 16", 57], ["R43", "Apr 8", 108], ["R13", "Standard NIH due dates", null]]);
    const plain = page();
    expect(plain.parents).toEqual([]);
    expect({ ...extras.counts, dates: 0 }).toEqual({ ...plain.counts, dates: 0 });
    expect(extras.rows.some((r) => extras.parents.some((p) => r.id.endsWith(p.id)))).toBe(false);
  });

  it("links each to its own page, and keeps them off the strip's dates", () => {
    expect(extras.parents[0]!.href).toBe(`/orbit/opportunities/${FIXTURE_EXTRAS.parents[0].id}`);
    expect(extras.dates.some((d) => extras.parents.some((p) => d.id.endsWith(p.id)))).toBe(false);
  });

  it("leaves out a closed one, and anything that is not a parent announcement", () => {
    const r01 = FIXTURE_EXTRAS.parents[0];
    const tolerance = base().notices.get(id("tolerance"))!.notice;
    const p = page({ parents: [{ ...r01, bucket: "closed" }, tolerance, r01, r01] });
    expect(p.parents.map((x) => x.id)).toEqual([r01.id]);
  });

  it("is the same list in every community", () => {
    const one = buildToday(fixtureTodayFacts({ community: "immunox", includeLeads: false, extras: true }));
    expect(one.parents.map((p) => p.id)).toEqual(extras.parents.map((p) => p.id));
    expect(one.parents[0]!.href).toContain("community=immunox");
  });
});
