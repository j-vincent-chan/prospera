/**
 * @vitest-environment jsdom
 *
 * One opportunity's page in Orbit: what the server's render says, and what
 * the decisions, the evidence panel and the campus block do, with the
 * actions stood in for. Every person and notice here is invented.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const { world, stand } = vi.hoisted(() => {
  const world = { calls: [] as Array<[string, unknown]>, answers: {} as Record<string, unknown>, refreshed: 0 };
  /** A stand-in for one action: it notes the call and gives the answer set for it. */
  const stand = (name: string) => async (input: unknown) => (world.calls.push([name, input]), world.answers[name] ?? { ok: true });
  return { world, stand };
});

vi.mock("@/app/actions/orbit-match-actions", () => ({ shortlistMatchAction: stand("shortlist"), snoozeMatchAction: stand("snooze"), setAsideMatchAction: stand("setAside"), bringBackMatchAction: stand("bringBack") }));
vi.mock("@/app/actions/orbit-campus-actions", () => ({ recordCampusAction: stand("record"), clearCampusAction: stand("clear"), undoCampusAction: stand("undoCampus") }));
vi.mock("@/app/actions/orbit-opportunity-actions", () => ({ watchOpportunityAction: stand("watch") }));
vi.mock("@/app/actions/orbit-write-actions", async () => {
  const { fixtureWriteFacts } = await import("@/lib/orbit/fixtures/write");
  const { buildComposer } = await import("@/lib/orbit/write/model");
  return {
    // Opening the composer reads; the invented composer is what it reads here.
    openComposerAction: async (input: { opportunityId: string; people: string[] }) => (world.calls.push(["open", input]), { ok: true, composer: buildComposer(fixtureWriteFacts(input.opportunityId, input.people)!) }),
    sendMessageAction: stand("send"),
    sendFollowUpAction: stand("reply"),
    recordAnswerAction: stand("answer"),
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => void (world.refreshed += 1) }) }));

import { OpportunityScreen } from "@/components/orbit/opportunity/opportunity-screen";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import { buildOpportunityPage, type OpportunityPage, type PageFacts } from "@/lib/orbit/opportunity/model";

const id = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
const pageFor = (key: string, over: Partial<PageFacts> = {}): OpportunityPage => buildOpportunityPage({ ...fixturePageFacts(id(key), { community: null, includeLeads: false })!, ...over });
const screen = (page: OpportunityPage, evidence: string | null = null) => (
  <OrbitSurfaceProvider fontVariables="font-a">
    <OrbitToastProvider>
      <OpportunityScreen page={page} listHref="/orbit/opportunities" initialEvidence={evidence} />
    </OrbitToastProvider>
  </OrbitSurfaceProvider>
);
const html = (key: string, over: Partial<PageFacts> = {}) => renderToString(screen(pageFor(key, over))).replace(/<!-- -->/g, "");
const words = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, " ");

async function mount(ui: React.ReactNode) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  await act(async () => root.render(ui));
  return host;
}
const named = (root: ParentNode, name: string | RegExp) => Array.from(root.querySelectorAll<HTMLElement>("button, a, summary")).find((el) => (typeof name === "string" ? el.textContent?.replace(/\s+/g, " ").trim() === name : name.test(el.textContent ?? "")));
const click = (el: HTMLElement | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
const toasts = () => Array.from(document.body.querySelectorAll('[role="status"], [role="alert"]')).map((t) => t.textContent ?? "");
const setValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

beforeEach(() => {
  world.calls = [];
  world.answers = {};
  world.refreshed = 0;
  window.history.replaceState(null, "", `/orbit/opportunities/${id("tolerance")}`);
});

describe("the page as the server renders it", () => {
  it("gives the notice's facts: kind, title, summary, amount and whose date", () => {
    const text = words(html("tolerance"));
    expect(text).toContain("NIH · NIDDK · R01 · Targeted");
    expect(text).toContain("Immune tolerance in type 1 diabetes");
    expect(text).toContain("Up to $500,000");
    expect(text).toContain("Sponsor date Feb 16 · 57 days · 35 working");
    expect(text).toContain("OSR routing Feb 8");
    expect(text).toContain("Clinical trials are not allowed.");
    expect(text).not.toMatch(/internal/i);
  });
  it("lists the people in range with a tier as a shape and a word, a reason and a last funded year", () => {
    const markup = html("tolerance");
    const heads = Array.from(markup.matchAll(/<th role="columnheader" scope="col"[^>]*>([^<]+)<\/th>/g)).map((m) => m[1]);
    expect(heads).toEqual(["Person", "Fit", "Why", "Last funded year", "Where it stands", "Next"]);
    const text = words(markup);
    expect(text).toContain("Four people in range");
    expect(text).toContain(person("maya").name);
    expect(text).toContain("Close fit");
    expect(text).toContain("Worth checking");
    expect(markup).toContain("rounded-full bg-orbit-mint");
    expect(markup).toContain("rotate-45 bg-orbit-amber");
    expect(text).toContain("It does not say when funding ends.");
    expect(text).toContain("Eligibility not settled");
  });
  it("never shows a score", () => {
    for (const n of FIXTURE_NOTICES) {
      const text = words(renderToString(screen(buildOpportunityPage(fixturePageFacts(n.id, { community: null, includeLeads: true })!))));
      expect(text).not.toMatch(/\d\s?%/);
      expect(text).not.toMatch(/\bfit score\b|\bprobab|\b0\.\d+\b/i);
    }
  });
  it("says a value once when it is the same for everyone, and drops its column", () => {
    const markup = html("repair");
    expect(words(markup)).toContain("The same for all. Worth checking. New.");
    const heads = Array.from(markup.matchAll(/<th role="columnheader" scope="col"[^>]*>([^<]+)<\/th>/g)).map((m) => m[1]);
    expect(heads).toEqual(["Person", "Why", "Last funded year", "Next"]);
  });
  it("folds away the set aside, the snoozed and the ruled out, each with its reason", () => {
    const text = words(html("memory"));
    expect(text).toContain("Set aside or snoozed · 2");
    expect(text).toContain("Set aside · Reason: already aware");
    expect(text).toContain("Snoozed · Comes back Feb 10");
    expect(text).toContain("Ruled out · 2");
    expect(text).toContain("The record has too little overlap with the topic.");
  });
  it("puts someone who found it themselves above the table", () => {
    const markup = html("memory");
    expect(words(markup)).toContain(`${person("ines").name} found this and asked about it, Dec 18.`);
    expect(markup.indexOf("found this and asked")).toBeLessThan(markup.indexOf("<table"));
  });
  it("says a pair has no assessment, and shows no tier shape for it", () => {
    const markup = html("rural");
    const text = words(markup);
    expect(text).toContain("Not assessed yet");
    expect(text).toContain("Not assessed against this notice.");
    expect(text).toContain("That is not the same as nobody fitting it.");
    expect(markup).not.toContain("bg-orbit-mint");
    expect(markup).not.toContain("rotate-45 bg-orbit-amber");
    expect(named(document.createRange().createContextualFragment(markup), /^Shortlist/)).toBeUndefined();
  });
  it("links the funder's notice and the classic page only where there is one", () => {
    expect(html("tolerance")).not.toContain("View notice");
    const linked = html("tolerance", { links: { notice: "https://example.org/notice", classic: `/opportunities/${id("tolerance")}` } });
    expect(linked).toContain('href="https://example.org/notice"');
    expect(linked).toContain(`href="/opportunities/${id("tolerance")}"`);
  });
});

describe("the campus block", () => {
  it("shows the internal deadline the program gave, who recorded it, and where the process stands", () => {
    const text = words(html("repair"));
    expect(text).toContain("Limited submission · one goes forward");
    expect(text).toContain("Internal applications are due Dec 29.");
    expect(text).toContain("✓ Program asked");
    expect(text).toContain("✓ Internal deadline known");
    expect(text).toContain("○ People asked");
    expect(text).toContain("Update what they said");
    expect(text).toContain("InfoReady");
  });
  it("is absent where nothing says the notice is limited", () => {
    expect(html("tolerance")).not.toContain("Limited submission");
  });
  it("quotes the notice's own sentence when that is all there is, and offers Not limited", async () => {
    const host = await mount(screen(pageFor("spatial")));
    expect(host.textContent).toContain("May be a limited submission");
    expect(host.textContent).toContain("“Each institution may submit one concept note.”");
    expect(host.textContent).toContain("It has not been confirmed with campus.");
    await click(named(host, "Not limited"));
    expect(world.calls).toEqual([["record", { opportunityId: id("spatial"), state: "not_limited", reportedDue: null, note: null }]]);
  });
  it("opens an editable question to the program, addressed to it, that the person sends from their own mail", async () => {
    const host = await mount(screen(pageFor("spatial")));
    await click(named(host, "Ask the program"));
    const panel = dialog()!;
    expect(panel.textContent).toContain("limitedsubmissions@ucsf.edu");
    expect(panel.textContent).toContain("Prospera does not send it.");
    const subject = panel.querySelector<HTMLInputElement>('input[type="text"]')!;
    const body = panel.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(body.value).toContain("Is UCSF running an internal selection for");
    await setValue(subject, "A question about one notice");
    await setValue(body, "Hello, is there a deadline?");
    const mail = named(panel, "Open in my mail") as HTMLAnchorElement;
    expect(mail.getAttribute("href")).toBe("mailto:limitedsubmissions@ucsf.edu?subject=A%20question%20about%20one%20notice&body=Hello%2C%20is%20there%20a%20deadline%3F");
    expect(world.calls).toEqual([]);
    await click(named(panel, "Mark as asked"));
    expect(world.calls).toEqual([["record", { opportunityId: id("spatial"), state: "asked", reportedDue: null, note: null }]]);
  });
  it("records the date the program gave, and offers Undo with what was there before", async () => {
    world.answers.record = { ok: true, previous: { state: "asked", reportedDue: null, note: null }, stamp: "2026-12-21T18:00:00.000Z" };
    const host = await mount(screen(pageFor("spatial")));
    await click(named(host, "Record what they said"));
    const panel = dialog()!;
    const date = panel.querySelector<HTMLInputElement>('input[type="date"]')!;
    expect(date.value).toBe("");
    await click(named(panel, "Save this deadline"));
    expect(panel.textContent).toContain("Enter the date the program gave.");
    expect(world.calls).toEqual([]);
    await setValue(date, "2027-03-01");
    await setValue(panel.querySelector<HTMLInputElement>('input[type="text"]')!, "By email");
    await click(named(panel, "Save this deadline"));
    expect(world.calls).toEqual([["record", { opportunityId: id("spatial"), state: "known", reportedDue: "2027-03-01", note: "By email" }]]);
    expect(toasts().join(" ")).toContain("Saved. Internal deadline Mar 1.");
    expect(world.refreshed).toBe(1);
    expect(dialog()).toBeNull();
    await click(named(document.body, "Undo"));
    expect(world.calls[1]).toEqual(["undoCampus", { opportunityId: id("spatial"), stamp: "2026-12-21T18:00:00.000Z", previous: { state: "asked", reportedDue: null, note: null } }]);
  });
  it("records that it has passed, or that no selection is planned, without a date", async () => {
    const host = await mount(screen(pageFor("spatial")));
    await click(named(host, "Record what they said"));
    await click(named(dialog()!, "It has already passed"));
    await click(named(host, "Record what they said"));
    await click(named(dialog()!, "No selection is planned"));
    expect(world.calls.map(([name, input]) => [name, (input as { state: string }).state])).toEqual([["record", "passed"], ["record", "none"]]);
  });
  it("lets a record be cleared, and a dismissal be taken back", async () => {
    const host = await mount(screen(pageFor("repair")));
    await click(named(host, "Update what they said"));
    await click(named(dialog()!, "Clear the record"));
    expect(world.calls).toEqual([["clear", { opportunityId: id("repair") }]]);

    world.calls = [];
    const dismissed = await mount(screen(pageFor("spatial", { check: { state: "not_limited", reportedDue: null, note: null, updatedBy: "someone", updatedByName: "A teammate", updatedAt: "2026-12-20T18:00:00Z" } })));
    expect(dismissed.textContent).toContain("Marked as not a limited submission");
    await click(named(dismissed, "Bring the question back"));
    expect(world.calls).toEqual([["clear", { opportunityId: id("spatial") }]]);
  });
  it("shows a refusal as it came, and changes nothing on screen", async () => {
    world.answers.record = { ok: false, error: "That date has passed." };
    const host = await mount(screen(pageFor("spatial")));
    await click(named(host, "Not limited"));
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain("That date has passed.");
    expect(world.refreshed).toBe(0);
  });
});

describe("decisions", () => {
  it("shortlists from the row, says nothing was sent, and offers Undo", async () => {
    const host = await mount(screen(pageFor("tolerance")));
    await click(named(host, `Shortlist ${person("theo").name}`));
    expect(world.calls).toEqual([["shortlist", { opportunityId: id("tolerance"), investigatorId: person("theo").id, label: "strong" }]]);
    expect(toasts().join(" ")).toContain(`Shortlisted ${person("theo").name}. Nothing has been sent.`);
    expect(world.refreshed).toBe(1);
    await click(named(document.body, "Undo"));
    expect(world.calls[1]).toEqual(["bringBack", { opportunityId: id("tolerance"), investigatorId: person("theo").id }]);
  });
  it("offers one main action in a row: a nudge for someone asked is there, and is not the main one", async () => {
    const host = await mount(screen(pageFor("tolerance")));
    const rows = Array.from(host.querySelectorAll("tbody tr"));
    const maya = rows.find((r) => r.textContent?.includes(person("maya").name))!;
    expect(named(maya, /^Shortlist/)).toBeUndefined();
    expect(named(maya, /^Evidence/)).toBeDefined();
    expect(named(maya, /^Nudge/)!.className).not.toContain("bg-orbit-act");
    for (const r of rows) expect(r.querySelectorAll(".bg-orbit-act").length).toBeLessThanOrEqual(1);
  });
  it("in fixtures mode says nothing was saved, and does not call it a failure", async () => {
    world.answers.shortlist = { ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." };
    const host = await mount(screen(pageFor("tolerance")));
    await click(named(host, `Shortlist ${person("theo").name}`));
    expect(document.body.querySelector('[role="status"]')?.textContent).toContain("Fixtures mode. Nothing was saved or sent.");
    expect(document.body.querySelector('[role="alert"]')).toBeNull();
    expect(world.refreshed).toBe(0);
  });
  it("brings a set-aside match back from the fold", async () => {
    const host = await mount(screen(pageFor("memory")));
    await click(named(host, `Bring back ${person("sana").name}`));
    expect(world.calls).toEqual([["bringBack", { opportunityId: id("memory"), investigatorId: person("sana").id }]]);
    expect(toasts().join(" ")).toContain(`${person("sana").name} is back under New.`);
  });
  it("watches the opportunity", async () => {
    const host = await mount(screen(pageFor("tolerance", { watched: false })));
    await click(named(host, "Watch"));
    expect(world.calls).toEqual([["watch", { opportunityId: id("tolerance"), watching: true }]]);
  });
});

describe("writing to people", () => {
  const rowOf = (host: HTMLElement, who: string) => Array.from(host.querySelectorAll("tbody tr")).find((r) => r.textContent?.includes(person(who).name))!;
  const tick = (row: Element) => act(async () => void row.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  const opens = () => world.calls.filter(([name]) => name === "open").map(([, input]) => input);

  it("opens the composer from a row, and sends nothing by opening it", async () => {
    const host = await mount(screen(pageFor("tolerance")));
    await click(named(rowOf(host, "maya"), /^Nudge/));
    await act(async () => {});
    expect(dialog()!.getAttribute("aria-label")).toBe(`Nudge ${person("maya").name}`);
    expect(world.calls).toEqual([["open", { opportunityId: id("tolerance"), people: [person("maya").id] }]]);
  });
  it("makes Reply the main action for someone waiting on the office", async () => {
    const host = await mount(screen(pageFor("early")));
    const reply = named(rowOf(host, "sana"), /^Reply/)!;
    expect(reply.className).toContain("bg-orbit-act");
    await click(reply);
    await act(async () => {});
    expect(dialog()!.getAttribute("aria-label")).toBe(`Reply to ${person("sana").name}`);
  });
  it("lets people nobody has written to be ticked, and writes to the ticked together", async () => {
    const host = await mount(screen(pageFor("repair")));
    expect(host.textContent).toContain("Tick people to write to them together.");
    expect(named(host, /^Write to/)).toBeUndefined();
    await tick(rowOf(host, "maya"));
    expect(named(host, `Write to ${person("maya").name}`)).toBeDefined();
    await tick(rowOf(host, "theo"));
    await click(named(host, "Write to 2 people"));
    await act(async () => {});
    expect(opens()).toEqual([{ opportunityId: id("repair"), people: [person("maya").id, person("theo").id] }]);
    expect(dialog()!.getAttribute("aria-label")).toBe("Write to 2 people");
    expect(world.calls.filter(([name]) => name !== "open")).toEqual([]);
  });
  it("clears the ticks", async () => {
    const host = await mount(screen(pageFor("repair")));
    await tick(rowOf(host, "maya"));
    await click(named(host, "Clear"));
    expect(named(host, /^Write to/)).toBeUndefined();
    expect(rowOf(host, "maya").querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
  });
  it("offers no tick for someone already asked, or who has answered", async () => {
    const host = await mount(screen(pageFor("tolerance")));
    expect(rowOf(host, "maya").querySelector('input[type="checkbox"]')).toBeNull();
    expect(rowOf(host, "theo").querySelector('input[type="checkbox"]')).not.toBeNull();
  });
  it("opens the composer from the evidence panel, in its place", async () => {
    const host = await mount(screen(pageFor("repair")));
    await click(named(host, `Evidence for ${person("maya").name}`));
    expect(dialog()!.textContent).toContain("Sending it shortlists them too.");
    await click(named(dialog()!, "Write to Maya"));
    await act(async () => {});
    expect(document.body.querySelectorAll('[role="dialog"]').length).toBe(1);
    expect(dialog()!.getAttribute("aria-label")).toBe(`Write to ${person("maya").name}`);
    expect(window.location.search).toBe("");
  });
  it("says why someone cannot be written to", async () => {
    const host = await mount(screen(pageFor("memory")));
    await click(named(host, /Set aside or snoozed/));
    await click(named(host, `Evidence for ${person("sana").name}`));
    expect(dialog()!.textContent).toContain("Sana was set aside for this notice. Bring them back first.");
    expect(named(dialog()!, /^Write to/)).toBeUndefined();
  });
  it("records an answer that came by email, from the evidence panel", async () => {
    const host = await mount(screen(pageFor("tolerance")));
    await click(named(host, `Evidence for ${person("maya").name}`));
    const panel = dialog()!;
    expect(panel.textContent).toContain("An answer by email reaches your inbox, not Prospera.");
    await click(named(panel, "Record their answer"));
    expect(named(panel, "Record")!.hasAttribute("disabled")).toBe(true);
    await act(async () => void Array.from(panel.querySelectorAll<HTMLInputElement>('input[type="radio"]')).find((r) => r.value === "replied_interested")!.click());
    await setValue(panel.querySelector("textarea")!, "Yes, send the details.");
    await click(named(panel, "Record"));
    expect(world.calls).toEqual([["answer", { opportunityId: id("tolerance"), investigatorId: person("maya").id, answer: "replied_interested", note: "Yes, send the details." }]]);
    expect(toasts().join(" ")).toContain(`Recorded for ${person("maya").name}: interested.`);
    expect(world.refreshed).toBe(1);
  });
  it("offers no answer to record for someone nobody has written to", async () => {
    const host = await mount(screen(pageFor("tolerance")));
    await click(named(host, `Evidence for ${person("theo").name}`));
    expect(named(dialog()!, "Record their answer")).toBeUndefined();
  });
});

describe("the evidence panel", () => {
  const open = async (key: string, who: string) => {
    const host = await mount(screen(pageFor(key)));
    await click(named(host, `Evidence for ${person(who).name}`));
    return dialog()!;
  };

  it("opens on the person, with the reason, the cited records and what the reason rests on", async () => {
    const panel = await open("tolerance", "maya");
    expect(panel.getAttribute("aria-label")).toBe(`Evidence for ${person("maya").name}`);
    expect(panel.textContent).toContain(`${person("maya").name} and Immune tolerance in type 1 diabetes`);
    expect(panel.textContent).toContain("Her single-cell studies show how regulatory T cells protect pancreatic islets");
    expect(Array.from(panel.querySelectorAll("ol li")).length).toBe(3);
    expect(panel.textContent).toContain("Rests on two papers and an award.");
    expect(panel.textContent).toContain("Clinical trials are excluded, so the proposal has to stay on mechanisms.");
    expect(window.location.search).toBe(`?evidence=${person("maya").id}`);
  });
  it("says no paper is cited when the reason rests on a trial", async () => {
    expect((await open("therapy", "ines")).textContent).toContain("Rests on a trial. No paper is cited.");
  });
  it("shows the conversation so far, and offers no decision once one has started", async () => {
    const panel = await open("early", "sana");
    expect(panel.textContent).toContain("Dec 19 · Sana replied interested");
    expect(panel.textContent).toContain("The conversation with Sana has started");
    expect(named(panel, "Shortlist")).toBeUndefined();
    expect(named(panel, "Not a fit")).toBeUndefined();
  });
  it("says nothing has been sent where nothing has", async () => {
    expect((await open("tolerance", "theo")).textContent).toContain("Nothing has been sent from Prospera or logged for this pair.");
  });
  it("snoozes, and says when it comes back", async () => {
    world.answers.snooze = { ok: true, resurfaceOn: "2027-01-17" };
    const panel = await open("tolerance", "theo");
    await click(named(panel, "Snooze"));
    expect(world.calls).toEqual([["snooze", { opportunityId: id("tolerance"), investigatorId: person("theo").id, label: "strong" }]]);
    expect(toasts().join(" ")).toContain(`Snoozed ${person("theo").name}. It comes back Jan 17.`);
  });
  it("asks for a reason before setting a match aside, and sends the one chosen", async () => {
    const panel = await open("tolerance", "theo");
    await click(named(panel, "Not a fit"));
    expect(world.calls).toEqual([]);
    const setAside = named(panel, "Set aside") as HTMLButtonElement;
    expect(setAside.disabled).toBe(true);
    const radios = Array.from(panel.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
    expect(radios.map((r) => r.value)).toEqual(["wrong_area", "not_eligible", "wrong_person", "already_aware", "already_funded", "do_not_contact"]);
    await click(radios[1]);
    await click(named(panel, "Set aside"));
    expect(world.calls).toEqual([["setAside", { opportunityId: id("tolerance"), investigatorId: person("theo").id, reason: "not_eligible", label: "strong" }]]);
  });
  it("offers only Back to New on a match that was already decided", async () => {
    const host = await mount(screen(pageFor("memory")));
    await click(named(host, `Evidence for ${person("theo").name}`));
    const panel = dialog()!;
    expect(named(panel, "Shortlist")).toBeUndefined();
    await click(named(panel, "Back to New"));
    expect(world.calls).toEqual([["bringBack", { opportunityId: id("memory"), investigatorId: person("theo").id }]]);
  });
  it("opens from the address, and closes back to the page", async () => {
    const host = await mount(screen(pageFor("tolerance"), person("eli").id));
    expect(dialog()?.textContent).toContain(person("eli").name);
    expect(dialog()?.textContent).toContain("Eligibility is not settled: an independent appointment is required, and none is on file.");
    await click(named(dialog()!, /^$/) ?? (dialog()!.querySelector('button[aria-label="Close"]') as HTMLElement));
    expect(dialog()).toBeNull();
    expect(window.location.search).toBe("");
    expect(host.textContent).toContain("Four people in range");
  });
  it("ignores an address that names someone who is not on the page", async () => {
    await mount(screen(pageFor("tolerance"), "00000000-0000-4000-8000-00000000ffff"));
    expect(dialog()).toBeNull();
  });
});
