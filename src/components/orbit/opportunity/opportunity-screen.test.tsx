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

vi.mock("@/app/actions/orbit-match-actions", () => ({ shortlistMatchAction: stand("shortlist"), snoozeMatchAction: stand("snooze"), setAsideMatchAction: stand("setAside"), bringBackMatchAction: stand("bringBack"), undoShortlistMatchAction: stand("unshortlist") }));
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
    recordContactedOutsideAction: stand("outside"),
    undoContactedOutsideOrbitAction: stand("undoOutside"),
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => void (world.refreshed += 1) }) }));

import { OpportunityScreen } from "@/components/orbit/opportunity/opportunity-screen";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { FIXTURE_FORECAST } from "@/lib/orbit/fixtures/catalog";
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
  it("says the notice is open, and gives its stored facts under About this opportunity", () => {
    const markup = html("tolerance");
    expect(markup).toContain('data-status="open"');
    const text = words(markup);
    expect(text).toContain("About this opportunity");
    expect(text).toContain("Sponsor NIH Institute NIDDK Award type R01");
    expect(text).toContain("Amount Up to $500,000 Note The notice does not say whether this is for a year or for the whole award. Expected awards 6");
    expect(text).toContain("Eligible applicants Public and private institutions of higher education, nonprofits, hospitals Clinical trials Not allowed. Mechanistic studies only");
    expect(text).toContain("Posted Oct 6 Opened Nov 16 Next due Feb 16 · in 57 days");
    // An open notice needs no sentence about its status.
    expect(markup).not.toContain('role="note"');
  });
  it("says in a sentence that a closed notice is closed", () => {
    const base = fixturePageFacts(id("tolerance"), { community: null, includeLeads: false })!;
    const markup = html("tolerance", { notice: { ...base.notice, bucket: "closed", due: null, dueNote: "Closed Sep 3" }, matching: "closed", people: [], ruledOut: [] });
    expect(markup).toContain('data-status="closed"');
    expect(words(markup)).toContain("Closed. Closed Sep 3. Applications are no longer accepted, and closed notices are not read against anyone.");
  });
  it("names the two links apart: Prospera's page is this one, and the other is the funder's", () => {
    const text = words(html("tolerance", { links: { notice: "https://example.org/notice", classic: null } }));
    expect(text).toContain("Funder’s page");
    expect(text).not.toContain("View notice");
  });
  it("gives the notice's facts: kind, title, summary, amount and whose date", () => {
    const text = words(html("tolerance"));
    expect(text).toContain("NIH · NIDDK · R01 · Targeted");
    expect(text).toContain("Immune tolerance in type 1 diabetes");
    expect(text).toContain("Up to $500,000");
    expect(text).toContain("Next due date Feb 16 57 days away, 35 of them working. Then Jun 16.");
    expect(text).toContain("Feb 8 Send it to OSR for the campus review.");
    expect(text).toContain("Clinical trials are not allowed");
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
    expect(text).toContain("Considered and ruled out · 2");
    // The list says how anyone comes to be read against a notice, and each row why this person was ruled out.
    expect(text).toContain("Each person here was read against this notice because their papers, awards or trials are among the closest in the directory to its subject.");
    expect(text).toContain("Ruled out because: The record has too little overlap with the topic.");
    // Where the assessment says what brought the person up, the row says that too.
    expect(words(html("tolerance"))).toContain("Considered because: Published work on autoimmune disease, which is the notice’s subject. Ruled out because: The research approach differs from what the notice asks for.");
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

describe("choosing who to check", () => {
  const checks = (host: HTMLElement) => host.querySelector<HTMLElement>('[aria-labelledby="orbit-checks-heading"]')!;
  it("opens with nobody chosen, so the page names no one above the list of people", async () => {
    const markup = html("repair");
    const text = words(markup);
    expect(text).toContain("Who fits?");
    expect(text).toContain("Six checks for any investigator");
    const host = await mount(screen(pageFor("repair")));
    expect(host.querySelectorAll('[aria-pressed="true"]').length).toBe(0);
    expect(named(host.querySelector('[aria-labelledby="orbit-fit-heading"]')!, /^Shortlist/)).toBeUndefined();
  });
  it("lists people by surname, whatever their fit", async () => {
    const host = await mount(screen(pageFor("tolerance")));
    const names = Array.from(host.querySelectorAll<HTMLOptionElement>('select[aria-label="Choose a person"] option')).slice(1).map((o) => o.textContent!);
    expect(names).toEqual([...names].sort((a, b) => a.split(" ").at(-1)!.localeCompare(b.split(" ").at(-1)!)));
  });
  it("fills the checks in for the person chosen, offers their one next step, and clears", async () => {
    const host = await mount(screen(pageFor("repair")));
    const fit = host.querySelector<HTMLElement>('[aria-labelledby="orbit-fit-heading"]')!;
    await click(named(fit, person("eli").name));
    expect(checks(host).textContent).toContain(`Six checks for ${person("eli").name}`);
    expect(checks(host).querySelector('[data-check="research"]')!.getAttribute("data-status")).toBe("confirm");
    await click(named(fit, `Shortlist ${person("eli").name}`));
    expect(world.calls).toEqual([["shortlist", { opportunityId: id("repair"), investigatorId: person("eli").id, label: "moderate" }]]);
    await click(named(fit, /^Clear/));
    expect(checks(host).textContent).toContain("Six checks for any investigator");
  });
  it("offers the full answer under the reason, apart from the next step, and opens the evidence with it", async () => {
    const host = await mount(screen(pageFor("repair")));
    const fit = host.querySelector<HTMLElement>('[aria-labelledby="orbit-fit-heading"]')!;
    expect(named(fit, /^Read the full answer/)).toBeUndefined();
    await click(named(fit, person("eli").name));
    const full = named(fit, `Read the full answer on ${person("eli").name}`)!;
    expect(full.className).not.toContain("bg-orbit-act");
    expect(full.parentElement!.contains(named(fit, `Shortlist ${person("eli").name}`)!)).toBe(false);
    expect(full.parentElement!.previousElementSibling!.tagName).toBe("P");
    expect(named(fit, /^Read evidence/)).toBeUndefined();
    await click(full);
    expect(dialog()!.getAttribute("aria-label")).toBe(`Evidence for ${person("eli").name}`);
  });
  it("shows no ring and no checks for a closed notice", () => {
    const base = fixturePageFacts(id("tolerance"), { community: null, includeLeads: false })!;
    const markup = html("tolerance", { notice: { ...base.notice, bucket: "closed", due: null, dueNote: "Closed Sep 3" }, matching: "closed", people: [], ruledOut: [] });
    expect(markup).not.toContain("orbit-fit-heading");
    expect(markup).not.toContain("orbit-checks-heading");
  });
});

describe("sharing", () => {
  it("opens a note the person can edit, and copies it with the page's plain address", async () => {
    const written: string[] = [];
    vi.stubGlobal("navigator", { clipboard: { writeText: async (t: string) => void written.push(t) } });
    window.history.replaceState(null, "", `/orbit/opportunities/${id("tolerance")}?evidence=x`);
    const host = await mount(screen(pageFor("tolerance")));
    await click(named(host, "Share"));
    const box = host.querySelector<HTMLTextAreaElement>('[aria-label="Share this opportunity"] textarea')!;
    expect(box.value).toBe("Immune tolerance in type 1 diabetes, NIH R01. Up to $500,000, up to 5 years. Next due date Feb 16.");
    await setValue(box, "Have a look.");
    await click(named(host, "Copy note and link"));
    expect(written).toEqual([`Have a look.\n${window.location.origin}/orbit/opportunities/${id("tolerance")}`]);
    expect(toasts().join(" ")).toContain("Note and link copied.");
    expect(world.calls).toEqual([]);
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
    expect(world.calls[1]).toEqual(["unshortlist", { opportunityId: id("tolerance"), investigatorId: person("theo").id }]);
  });
  it("keeps Undo shortlist on the row of someone shortlisted, for after the message at the top has gone", async () => {
    const host = await mount(screen(pageFor("memory")));
    const maya = Array.from(host.querySelectorAll("tbody tr")).find((r) => r.textContent?.includes(person("maya").name))!;
    expect(maya.textContent).toContain("Shortlisted");
    await click(named(maya, `Undo shortlist of ${person("maya").name}`));
    expect(world.calls).toEqual([["unshortlist", { opportunityId: id("memory"), investigatorId: person("maya").id }]]);
    expect(toasts().join(" ")).toContain(`${person("maya").name} is no longer shortlisted. Nothing had been sent.`);
    expect(world.refreshed).toBe(1);
  });
  it("offers no Undo shortlist once someone has been written to, or before they are shortlisted", async () => {
    const host = await mount(screen(pageFor("tolerance")));
    // Maya has been asked about this notice; Theo is new.
    expect(named(host, /^Undo shortlist/)).toBeUndefined();
    expect(host.querySelector("[data-row-extras]")).toBeNull();
  });
  it("says the same in the evidence panel, where the way back used to read Back to New", async () => {
    const host = await mount(screen(pageFor("memory")));
    await click(named(host, `Read evidence for ${person("maya").name}`));
    const panel = dialog()!;
    expect(named(panel, "Back to New")).toBeUndefined();
    expect(panel.textContent).toContain("Undo shortlist takes this person off the notice’s list in Outreach.");
    await click(named(panel, "Undo shortlist"));
    expect(world.calls).toEqual([["unshortlist", { opportunityId: id("memory"), investigatorId: person("maya").id }]]);
  });
});

describe("a contact made outside Prospera", () => {
  const mayaRow = (host: HTMLElement) => Array.from(host.querySelectorAll("tbody tr")).find((r) => r.textContent?.includes(person("maya").name))!;
  /** Maya on the memory notice, recorded as contacted by the strategist's own email: Asked, with no message from Prospera. */
  const contacted = (): Partial<PageFacts> => ({
    people: fixturePageFacts(id("memory"), { community: null, includeLeads: false })!.people.map((p) => (p.id === person("maya").id && p.recipient ? { ...p, recipient: { ...p.recipient, status: "contacted" as const, contactedAt: "2026-12-20T20:00:00.000Z", sentCount: 0 } } : p)),
  });

  it("is recorded from the row of someone shortlisted: the panel opens on its form, and nothing is sent", async () => {
    const host = await mount(screen(pageFor("memory")));
    await click(named(mayaRow(host), /^Contacted outside Prospera/));
    const panel = dialog()!;
    expect(panel.textContent).toContain(`How did you contact ${person("maya").name.split(" ")[0]}?`);
    const ways = Array.from(panel.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
    expect(ways.map((r) => [r.value, r.checked])).toEqual([["email", true], ["conversation", false], ["other", false]]);
    const day = panel.querySelector<HTMLInputElement>('input[type="date"]')!;
    expect(day.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(day.max).toBe(day.value);
    await setValue(panel.querySelector("textarea")!, "  Sent her the notice from my own inbox.  ");
    await click(named(panel, "Record"));
    expect(world.calls).toEqual([["outside", { opportunityId: id("memory"), investigatorId: person("maya").id, how: "email", on: day.value, note: "Sent her the notice from my own inbox." }]]);
    expect(toasts().join(" ")).toContain(`Recorded: you contacted ${person("maya").name} outside Prospera. Nothing was sent.`);
    await click(named(document.body, "Undo"));
    expect(world.calls[1]).toEqual(["undoOutside", { opportunityId: id("memory"), investigatorId: person("maya").id }]);
  });
  it("can be put away without recording anything", async () => {
    const host = await mount(screen(pageFor("memory")));
    await click(named(mayaRow(host), /^Contacted outside Prospera/));
    await click(named(dialog()!, "Cancel"));
    expect(dialog()!.textContent).not.toContain("How did you contact");
    expect(named(dialog()!, "Contacted outside Prospera")).toBeDefined();
    expect(world.calls).toEqual([]);
  });
  it("is offered in the panel for someone new too, beside writing to them, and says it shortlists on the way", async () => {
    const host = await mount(screen(pageFor("tolerance")));
    await click(named(host, `Read evidence for ${person("theo").name}`));
    const panel = dialog()!;
    await click(named(panel, "Contacted outside Prospera"));
    expect(panel.textContent).toContain("and is shortlisted on the way. Nothing is sent.");
  });
  it("is not offered for someone Prospera has already written to", async () => {
    const host = await mount(screen(pageFor("tolerance")));
    await click(named(host, `Read evidence for ${person("maya").name}`));
    expect(named(dialog()!, "Contacted outside Prospera")).toBeUndefined();
    expect(named(dialog()!, "Undo contacted")).toBeUndefined();
  });
  it("shows on the row afterwards, with its own way back", async () => {
    const host = await mount(screen(pageFor("memory", contacted())));
    const row = mayaRow(host);
    expect(row.textContent).toContain("Asked");
    expect(row.textContent).toContain("contacted outside Prospera");
    expect(named(row, /^Undo shortlist/)).toBeUndefined();
    await click(named(row, /^Undo contacted/));
    expect(world.calls).toEqual([["undoOutside", { opportunityId: id("memory"), investigatorId: person("maya").id }]]);
    expect(toasts().join(" ")).toContain(`${person("maya").name} is shortlisted again, with nothing sent.`);
  });
  it("can be taken back from the panel as well, where their answer can also be recorded", async () => {
    const host = await mount(screen(pageFor("memory", contacted())));
    await click(named(host, `Read evidence for ${person("maya").name}`));
    const panel = dialog()!;
    expect(named(panel, "Record their answer")).toBeDefined();
    await click(named(panel, "Undo contacted"));
    expect(world.calls).toEqual([["undoOutside", { opportunityId: id("memory"), investigatorId: person("maya").id }]]);
  });
  it("offers one main action in a row: a nudge for someone asked is there, and is not the main one", async () => {
    const host = await mount(screen(pageFor("tolerance")));
    const rows = Array.from(host.querySelectorAll("tbody tr"));
    const maya = rows.find((r) => r.textContent?.includes(person("maya").name))!;
    expect(named(maya, /^Shortlist/)).toBeUndefined();
    expect(named(maya, /^Read evidence/)!.className).not.toContain("bg-orbit-act");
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
    await click(named(host, `Read evidence for ${person("maya").name}`));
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
    await click(named(host, `Read evidence for ${person("sana").name}`));
    expect(dialog()!.textContent).toContain("Sana was set aside for this notice. Bring them back first.");
    expect(named(dialog()!, /^Write to/)).toBeUndefined();
  });
  it("records an answer that came by email, from the evidence panel", async () => {
    const host = await mount(screen(pageFor("tolerance")));
    await click(named(host, `Read evidence for ${person("maya").name}`));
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
    await click(named(host, `Read evidence for ${person("theo").name}`));
    expect(named(dialog()!, "Record their answer")).toBeUndefined();
  });
});

describe("the evidence panel", () => {
  const open = async (key: string, who: string, over: Partial<PageFacts> = {}) => {
    const host = await mount(screen(pageFor(key, over)));
    await click(named(host, `Read evidence for ${person(who).name}`));
    return dialog()!;
  };
  /** The same people with no plain-English reading on file, which is every pair until one is written for it. */
  const unread = (key: string): Partial<PageFacts> => ({ people: fixturePageFacts(id(key), { community: null, includeLeads: false })!.people.map((p) => ({ ...p, reading: null })) });

  it("opens on the person, with the reason, the cited records and what the reason rests on", async () => {
    // Eli has no Fit-v3 answer on file, so the panel shows the reason and its records.
    const panel = await open("tolerance", "eli");
    expect(panel.getAttribute("aria-label")).toBe(`Evidence for ${person("eli").name}`);
    expect(panel.textContent).toContain(`${person("eli").name} and Immune tolerance in type 1 diabetes`);
    expect(panel.textContent).toContain("His experiments connect immune checkpoints to the recovery of injured islets.");
    expect(Array.from(panel.querySelectorAll("ol li")).length).toBe(2);
    expect(panel.textContent).toContain("Rests on a paper and an award.");
    expect(panel.textContent).toContain("Clinical trials are excluded, so the proposal has to stay on mechanisms.");
    expect(panel.querySelector("[data-account]")).toBeNull();
    expect(window.location.search).toBe(`?evidence=${person("eli").id}`);
  });
  it("lays a fuller assessment out in four parts: the verdict, why they fit, the caveats, and what would make it stronger", async () => {
    const panel = await open("tolerance", "maya", unread("tolerance"));
    const part = (name: string) => panel.querySelector<HTMLElement>(`[data-account="${name}"]`)!;
    expect(part("verdict").textContent).toBe(`${person("maya").name} is a close fit for Immune tolerance in type 1 diabetes. Her single-cell studies show how regulatory T cells protect pancreatic islets, the central question here.`);
    // Each point: the notice's own words, what the record shows for them, and the records behind it.
    expect(part("fits").querySelector("h3")!.textContent).toBe("Why Maya is a close fit");
    const points = Array.from(part("fits").querySelectorAll("ol > li"));
    expect(points).toHaveLength(2);
    expect(points[0]!.textContent).toContain("The notice asks: “Use cell experiments or single-cell assays”");
    expect(points[0]!.textContent).toContain("Her lab already profiles regulatory T cells inside islets one cell at a time");
    expect(points[0]!.querySelectorAll("ul li")).toHaveLength(1);
    expect(points[1]!.querySelectorAll("ul li")).toHaveLength(2);
    expect(part("fits").textContent).toContain("Rests on two papers and an award.");
    expect(part("caveats").querySelector("h3")!.textContent).toBe("What to check first");
    expect(part("caveats").textContent).toContain("Clinical trials are excluded, so the proposal has to stay on mechanisms.");
    expect(part("caveats").textContent).toContain("Her published work is in mouse models.");
    expect(part("stronger").querySelector("h3")!.textContent).toBe("What would make it stronger");
    expect(part("stronger").textContent).toContain("Ask whether she has access to human tissue");
    // No score anywhere in it.
    expect(panel.textContent).not.toMatch(/\d\s?%|score/i);
    expect(window.location.search).toBe(`?evidence=${person("maya").id}`);
  });
  it("lays a first-pass assessment out shorter: one point, the caveats, and no section it has nothing for", async () => {
    const panel = await open("tolerance", "theo", unread("tolerance"));
    const points = Array.from(panel.querySelectorAll('[data-account="fits"] ol > li'));
    expect(points).toHaveLength(1);
    expect(points[0]!.textContent).toContain("The notice asks: The notice asks for cell experiments or single-cell assays on islet protection. “Use cell experiments or single-cell assays”");
    expect(points[0]!.textContent).toContain("Single-cell experiments that track beta cell survival during autoimmune attack. His assays measure the outcome the notice cares about");
    expect(panel.querySelector('[data-account="caveats"]')).not.toBeNull();
    expect(panel.querySelector('[data-account="stronger"]')).toBeNull();
  });
  it("shows the plain-English reading where one is on file: the question, the answer, the grades, the points and what it depends on", async () => {
    const panel = await open("tolerance", "maya");
    const part = (name: string) => panel.querySelector<HTMLElement>(`[data-reading="${name}"]`)!;
    expect(panel.querySelector("h2")!.textContent).toBe(`Is ${person("maya").name} a good fit for Immune tolerance in type 1 diabetes?`);
    expect(panel.querySelector("[data-account]")).toBeNull();
    // All four grades are named, and this pair's is the one marked.
    const grades = Array.from(part("answer").querySelectorAll("ul[aria-label='Fit'] li"));
    expect(grades.map((g) => g.textContent!.replace(" (this match)", ""))).toEqual(["Close fit", "Worth checking", "Possible lead", "Ruled out"]);
    expect(grades.filter((g) => g.getAttribute("aria-current") === "true").map((g) => g.textContent)).toEqual(["Close fit (this match)"]);
    // The person's name is put in, and no placeholder is left anywhere.
    expect(part("answer").textContent).toContain("Maya is a strong candidate and worth contacting.");
    expect(panel.textContent).not.toMatch(/[{]first[}]|[{]name[}]/);
    expect(part("reasons").querySelector("h3")!.textContent).toBe("Why Maya is a strong match");
    expect(Array.from(part("reasons").querySelectorAll("h4")).map((h) => h.textContent)).toEqual(["Uses the method and the tissue the notice names", "Already funded to study this question"]);
    expect(part("caveats").querySelector("h3")!.textContent).toBe("What to check first");
    expect(part("depends").querySelector("h3")!.textContent).toBe("It depends on the project Maya proposes");
    expect(part("depends").textContent).toContain("Stronger if");
    expect(part("depends").textContent).not.toContain("Weaker if");
    expect(part("depends").textContent).toContain("Ask firstDoes Maya have access to human tissue?");
    expect(panel.textContent).not.toMatch(/\d\s?%|score/i);
    // The conversation is still there, after the reading.
    expect(panel.textContent).toContain("Dec 17 · you sent");
  });
  it("opens each point to the notice's own words and the records behind it, one at a time or all together", async () => {
    const panel = await open("tolerance", "maya");
    const pills = () => Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-reading="body"] li > button[aria-expanded]'));
    expect(pills().map((p) => p.textContent)).toEqual(["The notice, 1 paper", "The notice, 1 paper, 1 NIH award"]);
    // The first reason starts open. A caveat that rests on nothing cited has no pill.
    expect(pills().map((p) => p.getAttribute("aria-expanded"))).toEqual(["true", "false"]);
    expect(panel.textContent).toContain("The notice says“Use cell experiments or single-cell assays”");
    expect(panel.textContent).toContain("Regulatory T cells preserve tolerance in pancreatic islets");
    expect(panel.textContent).not.toContain("Regulatory T cells and beta cell survival");
    await click(pills()[1]);
    expect(panel.textContent).toContain("Regulatory T cells and beta cell survival");
    await click(named(panel, "Hide all sources"));
    expect(pills().map((p) => p.getAttribute("aria-expanded"))).toEqual(["false", "false"]);
    expect(panel.textContent).not.toContain("The notice says");
    await click(named(panel, "Show all sources"));
    expect(pills().map((p) => p.getAttribute("aria-expanded"))).toEqual(["true", "true"]);
  });
  it("keeps what speaks against the match from outside the assessment, after the reading's own cautions", async () => {
    const people = fixturePageFacts(id("tolerance"), { community: null, includeLeads: false })!.people.map((p) => (p.id === person("theo").id ? { ...p, doNotContact: true, eligibility: { text: "Verification needed", settled: false } } : p));
    const panel = await open("tolerance", "theo", { people });
    const heads = Array.from(panel.querySelectorAll('[data-reading="caveats"] h4')).map((h) => h.textContent);
    expect(heads).toEqual(["Trials are excluded", "Eligibility is not settled", "Marked do not contact"]);
    expect(panel.querySelector('[data-reading="caveats"]')!.textContent).toContain("Theo is marked do not contact on the profile.");
  });
  it("leaves out the sections a first-pass reading has nothing for, and keeps the same decisions in a bar at the bottom", async () => {
    const panel = await open("tolerance", "theo");
    expect(panel.querySelector('[data-reading="depends"]')).toBeNull();
    const bar = panel.querySelector<HTMLElement>('[data-reading="actions"]')!;
    expect(Array.from(bar.querySelectorAll("button")).map((b) => b.textContent)).toEqual(["Write to Theo", "Shortlist", "Snooze", "Not a fit", "Contacted outside Prospera"]);
    expect(bar.textContent).toContain("Sending it shortlists them too.");
    expect(bar.textContent).toContain("It never changes the assessment.");
    // There is one of each button in the panel, not a second set further up.
    expect(Array.from(panel.querySelectorAll("button")).filter((b) => b.textContent === "Shortlist")).toHaveLength(1);
    await click(named(bar, "Shortlist"));
    expect(world.calls).toEqual([["shortlist", { opportunityId: id("tolerance"), investigatorId: person("theo").id, label: "strong" }]]);
  });
  it("falls back to the assessment as it was for a pair in range with no reading", async () => {
    const panel = await open("tolerance", "eli");
    expect(panel.querySelector("[data-reading]")).toBeNull();
    expect(panel.querySelector("h2")!.textContent).toBe(`${person("eli").name} and Immune tolerance in type 1 diabetes`);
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
    await click(named(host, `Read evidence for ${person("theo").name}`));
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

describe("early looks at a forecast", () => {
  const forecastPage = (over: Partial<PageFacts> = {}) => buildOpportunityPage({ ...fixturePageFacts(FIXTURE_FORECAST.id, { community: null, includeLeads: false })!, ...over });
  const render = (over: Partial<PageFacts> = {}) => renderToString(screen(forecastPage(over))).replace(/<!-- -->/g, "");

  it("lists who to watch, says it is not an assessment, and offers no decision", () => {
    const markup = render();
    const text = words(markup);
    expect(text).toContain("People to watch when this opens");
    expect(text).toContain("An early look from the sponsor’s short summary, not a full assessment. It reads the science only, not eligibility.");
    expect(text).toContain("Sana Ellis");
    expect(text).toContain("Likely close fit");
    expect(text).toContain("May be worth checking");
    expect(text).toContain("Images local immune tolerance in human tissue; imaging inside living islets is not on record.");
    expect(text).not.toContain("Not assessed yet");
    // No tier's word or shape, and nothing to shortlist, write or open.
    expect(text).not.toMatch(/Close fit(?! )|Worth checking/);
    expect(markup).not.toContain("bg-orbit-mint");
    expect(text).not.toMatch(/Shortlist|Read evidence|Write to/);
  });
  it("links each person to their own page", () => {
    const markup = render();
    expect(markup).toContain(`href="/orbit/people/${person("sana").id}"`);
  });
  it("shows no table where nobody was flagged, and says how many were looked at", () => {
    const f = fixturePageFacts(FIXTURE_FORECAST.id, { community: null, includeLeads: false })!;
    const markup = render({ early: { ...f.early!, looks: [] } });
    expect(markup).not.toContain("data-early-looks");
    expect(words(markup)).toContain("Nobody flagged to watch yet");
  });
  it("leaves a forecast with nothing on file as it was", () => {
    const markup = render({ early: null });
    expect(markup).not.toContain("data-early-looks");
    expect(words(markup)).toContain("Not assessed yet");
  });
});
