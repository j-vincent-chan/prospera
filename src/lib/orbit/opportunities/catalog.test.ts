import { describe, expect, it } from "vitest";
import { fixtureCatalog } from "@/lib/orbit/fixtures/catalog";
import { bucketOf, buildCatalogIndex, CATALOG_COLUMNS, codesOf, passesFilter, sponsorName, toCatalogNotice, type CatalogNotice, type CatalogRow } from "@/lib/orbit/opportunities/catalog";
import type { SearchFilter } from "@/lib/orbit/search/parse";

const TODAY = "2026-12-21";

const row = (over: Partial<CatalogRow> = {}): CatalogRow => ({
  id: "n1",
  title: "Mechanisms of immune tolerance",
  agency: "National Institutes of Health",
  agency_code: "HHS-NIH11",
  opportunity_number: "PAR-27-101",
  activity_code: "R01",
  activity_title: "Research Project Grant",
  funding_instrument: "grant",
  nih_ic_tokens: ["niddk", "NIAID"],
  close_date: "2029-01-07",
  next_due: "2027-02-05",
  receipt_cycles: [{ due: "2027-02-05", kind: "new" }, { due: "2027-06-05", kind: "new" }],
  cycles_source: "nih_guide",
  standard_dates_apply: false,
  expiration_date: "2029-01-08",
  status: "posted",
  forecasted: false,
  award_ceiling: "500000",
  loi_due: null,
  clinical_trial_mode: "not_allowed",
  rd_investigator_tags: ["early_stage_investigator"],
  ...over,
});

describe("a stored notice as the list reads it", () => {
  it("keeps what the list shows and the search filters on", () => {
    expect(toCatalogNotice(row(), TODAY)).toEqual({
      id: "n1",
      title: "Mechanisms of immune tolerance",
      funder: "NIH",
      ics: ["NIDDK", "NIAID"],
      number: "PAR-27-101",
      code: "R01",
      mechanism: "Research Project Grant",
      bucket: "open",
      source: "open",
      standing: "actionable",
      reason: null,
      due: "2027-02-05",
      dueNote: null,
      ceiling: 500000,
      loi: null,
      early: true,
      trial: "not_allowed",
    });
  });
  it("asks for no announcement text", () => {
    for (const heavy of ["description", "guide_sections", "guide_html", "summary_text"]) expect(CATALOG_COLUMNS).not.toContain(heavy);
    // From the raw payload, one date and nothing else.
    expect(CATALOG_COLUMNS.match(/raw_payload_json/g)).toHaveLength(1);
    expect(CATALOG_COLUMNS).toContain("opens:raw_payload_json->summary->>forecasted_post_date");
  });
  it("shows no sponsor date for an NIH notice whose only date is its expiration", () => {
    const n = toCatalogNotice(row({ receipt_cycles: [], cycles_source: "simpler", next_due: null, standard_dates_apply: true }), TODAY);
    expect(n).toMatchObject({ bucket: "open", due: null, dueNote: "Standard NIH due dates" });
    expect(toCatalogNotice(row({ receipt_cycles: [], cycles_source: "simpler", next_due: null }), TODAY).dueNote).toBe("Due dates not yet published");
  });
  it("uses the close date of a notice with a single date", () => {
    const n = toCatalogNotice(row({ agency_code: "NSF", opportunity_number: "NSF-27-500", agency: "National Science Foundation", receipt_cycles: [], cycles_source: null, next_due: null, close_date: "2027-03-01", expiration_date: null }), TODAY);
    expect(n).toMatchObject({ funder: "NSF", bucket: "open", due: "2027-03-01", dueNote: null });
  });
  it("says a notice with no date has none", () => {
    const n = toCatalogNotice(row({ agency_code: "NSF", opportunity_number: null, receipt_cycles: [], cycles_source: null, next_due: null, close_date: null, expiration_date: null }), TODAY);
    expect(n).toMatchObject({ bucket: "open", due: null, dueNote: "No sponsor date listed" });
  });
  it("marks a notice whose last date has passed as closed", () => {
    const n = toCatalogNotice(row({ agency_code: "NSF", opportunity_number: null, receipt_cycles: [], cycles_source: null, next_due: null, close_date: "2026-09-03", expiration_date: null }), TODAY);
    expect(n).toMatchObject({ bucket: "closed", due: null, dueNote: "Closed Sep 3" });
  });
  it("keeps a forecast a forecast, with the day it is expected to open", () => {
    const n = toCatalogNotice(row({ forecasted: true, status: "forecasted", receipt_cycles: [], next_due: null, close_date: null, expiration_date: null, opens: "2027-03-15" }), TODAY);
    expect(n).toMatchObject({ bucket: "forecasted", due: null, dueNote: "Dates to be announced", opens: "2027-03-15" });
    expect(toCatalogNotice(row({ forecasted: true, opens: "soon" }), TODAY).opens).toBe(null);
    expect("opens" in toCatalogNotice(row(), TODAY)).toBe(false);
  });
  it("leaves out an amount of zero, and reads the two filter columns safely", () => {
    const n = toCatalogNotice(row({ award_ceiling: 0, clinical_trial_mode: "something_new", rd_investigator_tags: null, nih_ic_tokens: null, activity_title: null, funding_instrument: "Cooperative Agreement" }), TODAY);
    expect(n).toMatchObject({ ceiling: null, trial: "unknown", early: false, ics: [], mechanism: "Cooperative agreement" });
  });
});

describe("open, forecast or closed", () => {
  it("follows the rule the classic list filters on", () => {
    const b = (over: Partial<CatalogRow>) => bucketOf({ status: "posted", forecasted: false, next_due: null, close_date: null, ...over }, TODAY);
    expect(b({})).toBe("open");
    expect(b({ next_due: TODAY })).toBe("open");
    expect(b({ next_due: "2026-12-20" })).toBe("closed");
    // A next date ahead wins over a close date that has passed.
    expect(b({ next_due: "2027-01-05", close_date: "2026-01-01" })).toBe("open");
    expect(b({ close_date: "2026-12-20" })).toBe("closed");
    expect(b({ close_date: TODAY })).toBe("open");
    expect(b({ status: "archived", next_due: "2027-01-05" })).toBe("closed");
    expect(b({ forecasted: true, close_date: "2026-01-01" })).toBe("forecasted");
    expect(b({ status: "forecasted" })).toBe("forecasted");
  });

  it("takes the server's reading of the window over the stored dates, as the classic list does", () => {
    const b = (over: Partial<CatalogRow>) => bucketOf({ status: "posted", forecasted: false, next_due: null, close_date: null, ...over }, TODAY);
    // The stored date has passed, and the server holds the notice open for a later cycle.
    expect(b({ availability: "open", next_due: "2026-12-01" })).toBe("open");
    // The stored date is ahead, and the sponsor is not taking applications.
    expect(b({ availability: "closed", next_due: "2027-03-01" })).toBe("closed");
    expect(b({ availability: "forecasted" })).toBe("forecasted");
    // Dates that need a person to check them are not offered as open.
    expect(b({ availability: "review", next_due: "2027-03-01" })).toBe("closed");
  });

  it("shows the server's next date when it has one", () => {
    const n = toCatalogNotice(row({ availability: "open", current_due: "2027-02-05", next_due: "2026-10-05", close_date: null }), TODAY);
    expect([n.bucket, n.due]).toEqual(["open", "2027-02-05"]);
  });
});

describe("a notice that takes applications at any time", () => {
  // As NSF 26-518 is stored: a closing date fifty years out, which the sponsor's form asks for.
  const far = { agency_code: "NSF", opportunity_number: "26-518", close_date: "2076-10-05", next_due: "2076-10-05", current_due: null, receipt_cycles: [], cycles_source: "simpler" } as const;
  it("says it is rolling and gives no date", () => {
    const n = toCatalogNotice(row({ ...far, availability: "open", window_reason: "Rolling applications" }), TODAY);
    expect(n).toMatchObject({ bucket: "open", due: null, rolling: true, dueNote: "Rolling submissions, no deadline" });
  });
  it("does not call a notice rolling on its distant date alone", () => {
    const n = toCatalogNotice(row({ ...far, availability: "review", window_reason: "Verify distant deadline" }), TODAY);
    expect([n.due, n.rolling, n.dueNote]).toEqual([null, undefined, "No sponsor date listed"]);
  });
});

describe("the sponsor's short name", () => {
  it("names NIH by the classic rule, and other agencies from their code", () => {
    expect(sponsorName({ agency: "National Institutes of Health", agency_code: "HHS-NIH11" })).toBe("NIH");
    expect(sponsorName({ agency: null, agency_code: null, opportunity_number: "RFA-AI-27-010" })).toBe("NIH");
    expect(sponsorName({ agency: "Centers for Disease Control - NCCDPHP", agency_code: "HHS-CDC-NCCDPHP" })).toBe("CDC");
    expect(sponsorName({ agency: "U.S. National Science Foundation", agency_code: "NSF" })).toBe("NSF");
    expect(sponsorName({ agency: "Dept. of the Army -- USAMRAA", agency_code: "DOD-AMRAA" })).toBe("DoD");
    expect(sponsorName({ agency: "Health Resources and Services Administration", agency_code: "HHS-HRSA" })).toBe("HRSA");
  });
  it("falls back to the agency's own name, and says when there is none", () => {
    expect(sponsorName({ agency: "Alder Research Foundation", agency_code: null })).toBe("Alder Research Foundation");
    expect(sponsorName({ agency: null, agency_code: null })).toBe("Sponsor not named");
  });
});

describe("the catalog, ready to search", () => {
  const index = buildCatalogIndex(fixtureCatalog().notices);
  it("holds the invented catalog: the nine of the story, 1,295 more and one forecast", () => {
    expect(index.entries).toHaveLength(1305);
    expect(index.entries.filter((e) => e.notice.bucket === "forecasted")).toHaveLength(1);
    expect(new Set(index.entries.map((e) => e.notice.id)).size).toBe(1305);
  });
  it("knows which mechanisms, sponsors and institutes exist", () => {
    expect(index.facets.mechanisms.has("R01")).toBe(true);
    expect(index.facets.mechanisms.has("R99")).toBe(false);
    expect(index.facets.sponsors.has("NIH")).toBe(true);
    expect(index.facets.institutes.has("NIAID")).toBe(true);
    expect(codesOf("R61/R33")).toEqual(["R61", "R33"]);
    expect(codesOf("Discovery award")).toEqual([]);
  });
  it("knows its words", () => {
    expect(index.hasWord("islet")).toBe(true);
    expect(index.hasWord("maya")).toBe(false);
    expect(index.vocabulary()).toContain("diabetes");
    expect(index.vocabulary()).not.toContain("als");
  });
});

describe("whether a notice answers a filter", () => {
  const notice = (over: Partial<CatalogNotice>): CatalogNotice => ({ id: "n", title: "T", funder: "NIH", ics: ["NIAID"], number: null, code: "R01", mechanism: null, bucket: "open", due: "2027-02-05", dueNote: null, ceiling: 300_000, loi: null, early: false, trial: "unknown", ...over });
  const entry = (over: Partial<CatalogNotice> = {}) => buildCatalogIndex([notice(over)]).entries[0]!;
  const facts = { limited: new Set(["lim"]), inRangeFor: (id: string) => new Set(id === "p1" ? ["n"] : []) };
  const f = (filter: Record<string, unknown>) => ({ label: "", raw: "", group: "", ...filter }) as SearchFilter;

  it("reads a date window: from is included, before is not", () => {
    expect(passesFilter(entry(), f({ kind: "due", from: "2027-02-05", before: "2027-02-06" }), facts)).toBe(true);
    expect(passesFilter(entry(), f({ kind: "due", from: null, before: "2027-02-05" }), facts)).toBe(false);
    expect(passesFilter(entry({ due: null }), f({ kind: "due", from: null, before: "2099-01-01" }), facts)).toBe(false);
  });
  it("never passes an amount filter for a notice with no amount on file", () => {
    expect(passesFilter(entry(), f({ kind: "amount", min: 300_000, max: null }), facts)).toBe(true);
    expect(passesFilter(entry(), f({ kind: "amount", min: null, max: 299_999 }), facts)).toBe(false);
    expect(passesFilter(entry({ ceiling: null }), f({ kind: "amount", min: null, max: 1e9 }), facts)).toBe(false);
  });
  it("reads the rest from the notice and the facts", () => {
    expect(passesFilter(entry({ id: "lim" }), f({ kind: "limited" }), facts)).toBe(true);
    expect(passesFilter(entry(), f({ kind: "limited" }), facts)).toBe(false);
    expect(passesFilter(entry({ loi: "2027-01-05" }), f({ kind: "letter" }), facts)).toBe(true);
    expect(passesFilter(entry({ early: true }), f({ kind: "early" }), facts)).toBe(true);
    // Only a notice that says no trial passes; one that does not say is not assumed to.
    expect(passesFilter(entry({ trial: "not_allowed" }), f({ kind: "no_trial" }), facts)).toBe(true);
    expect(passesFilter(entry({ trial: "unknown" }), f({ kind: "no_trial" }), facts)).toBe(false);
    expect(passesFilter(entry({ code: "R61/R33" }), f({ kind: "mechanism", code: "R33" }), facts)).toBe(true);
    expect(passesFilter(entry(), f({ kind: "sponsor", sponsor: "NIH" }), facts)).toBe(true);
    expect(passesFilter(entry(), f({ kind: "institute", institute: "NIDDK" }), facts)).toBe(false);
    expect(passesFilter(entry(), f({ kind: "foundations" }), facts)).toBe(false);
    expect(passesFilter(entry({ foundation: true }), f({ kind: "foundations" }), facts)).toBe(true);
    expect(passesFilter(entry(), f({ kind: "person", personId: "p1" }), facts)).toBe(true);
    expect(passesFilter(entry(), f({ kind: "person", personId: "p2" }), facts)).toBe(false);
  });
});

describe("the sponsor's status and Prospera's reading of the dates are kept apart", () => {
  const seen = (over: Partial<CatalogRow>) => {
    const n = toCatalogNotice(row(over), TODAY);
    return { bucket: n.bucket, source: n.source, standing: n.standing, reason: n.reason };
  };
  it("keeps a notice the sponsor lists as open in the catalog when its dates need checking", () => {
    expect(seen({ availability: "review", window_reason: "No future application cycle", current_due: null })).toEqual({ bucket: "closed", source: "open", standing: "verify", reason: "Every application date listed has passed" });
  });
  it("keeps one the sponsor lists as open when Prospera finds no date ahead, with the reason", () => {
    expect(seen({ availability: "closed", window_reason: "Sponsor reports no upcoming dates and is awaiting a new publication", current_due: null })).toEqual({ bucket: "closed", source: "open", standing: "not_actionable", reason: "Sponsor reports no upcoming dates and is awaiting a new publication" });
  });
  it("lets the source close a notice", () => {
    expect(seen({ status: "closed", availability: "closed", window_reason: "Closed by sponsor" })).toEqual({ bucket: "closed", source: "closed", standing: "not_actionable", reason: "Closed on Simpler.Grants.gov" });
    expect(seen({ status: "archived", availability: "closed" }).source).toBe("archived");
    expect(seen({ status: "removed", availability: "closed", window_reason: "No longer listed by the sponsor" })).toEqual({ bucket: "closed", source: "removed", standing: "not_actionable", reason: "No longer listed on Simpler.Grants.gov" });
  });
  it("reads a removed notice as closed even without the server's reading", () => {
    expect(bucketOf({ status: "removed", forecasted: false, next_due: "2027-02-05", close_date: null }, TODAY)).toBe("closed");
  });
  it("works out the standing from the stored dates for a row that did not come from the catalog view", () => {
    expect(seen({ next_due: "2026-09-03", receipt_cycles: null, close_date: "2026-09-03" })).toMatchObject({ bucket: "closed", source: "open", standing: "not_actionable", reason: "Its application deadline has passed" });
  });
  it("filters on standing", () => {
    const index = buildCatalogIndex([toCatalogNotice(row({ id: "a", availability: "open" }), TODAY), toCatalogNotice(row({ id: "b", availability: "review", window_reason: "Missing application date" }), TODAY), toCatalogNotice(row({ id: "c", availability: "closed", window_reason: "Expired" }), TODAY)]);
    const none = { limited: new Set<string>(), inRangeFor: () => new Set<string>() };
    const pick = (standing: string) => index.entries.filter((e) => passesFilter(e, { label: "", raw: "", group: "", kind: "standing", standing } as SearchFilter, none)).map((e) => e.notice.id);
    expect(pick("verify")).toEqual(["b"]);
    expect(pick("not_actionable")).toEqual(["c"]);
  });
});
