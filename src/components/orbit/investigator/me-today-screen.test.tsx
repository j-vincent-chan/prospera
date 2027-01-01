/**
 * @vitest-environment jsdom
 *
 * The investigator's Today as it is used: nothing is sent by opening a row
 * or choosing an answer, what is sent is what was chosen, and an answered
 * row keeps its place. Everyone here is invented.
 */
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, onTestFinished, vi } from "vitest";

const server = vi.hoisted(() => ({ sent: [] as unknown[], marks: [] as unknown[], answer: { ok: true } as unknown, path: "/orbit/me/opportunities" }));
vi.mock("@/app/actions/orbit-investigator-actions", () => ({ answerCardAction: async (input: unknown) => (server.sent.push(input), server.answer), notMyLinkAction: async () => ({ ok: true }), saveNoticeAction: async (input: unknown) => (server.marks.push(input), { ok: true }) }));
vi.mock("@/app/actions/orbit-talk-actions", () => ({ sendMessageAction: async () => ({ ok: true }), settleMessageAction: async () => ({ ok: true }), addTaskAction: async () => ({ ok: true }), tickTaskAction: async () => ({ ok: true }), removeTaskAction: async () => ({ ok: true }) }));
// The search field can ask as someone looking at the pages. That action is the server's, which a browser test cannot load.
vi.mock("@/app/actions/orbit-search-as-actions", () => ({ searchAsAction: async () => ({ ok: false, error: "" }) }));
vi.mock("@/app/actions/auth", () => ({ signOut: async () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => server.path }));

import { MeShell } from "@/components/orbit/investigator/me-shell";
import { MeTodayScreen } from "@/components/orbit/investigator/me-today-screen";
import { fixtureInvestigatorFacts } from "@/lib/orbit/fixtures/investigator";
import type { InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { withBookmarks, withPlan, type MePlan } from "@/lib/orbit/investigator/plan";
import { buildMeToday } from "@/lib/orbit/investigator/today";
import { OWN_ACCOUNT } from "@/lib/orbit/links/paths";

const facts = (): InvestigatorFacts => structuredClone(fixtureInvestigatorFacts());
const built = (f = facts()) => buildMeToday(f, "ucsf");
const shell = (child: ReactElement, record = false) => (
  <MeShell fontVariables="font-a" fixtures={false} record={record}>
    {child}
  </MeShell>
);

async function mount(child: ReactElement, record = false) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    server.sent.length = 0;
    server.marks.length = 0;
    server.answer = { ok: true };
    server.path = "/orbit/me/opportunities";
  });
  const show = (c: ReactElement) => act(async () => root.render(shell(c, record)));
  await show(child);
  return { host, show };
}
const press = async (el: Element | null | undefined) => {
  if (!el) throw new Error("nothing to press");
  await act(async () => (el as HTMLElement).click());
  await act(async () => {});
};
const rowOf = (host: Element, id: string) => host.querySelector(`[data-row="${id}"]`)!;
const button = (within: Element, word: string) => Array.from(within.querySelectorAll("button")).find((b) => b.textContent!.replace(/:.*$/, "").replace("✓", "").trim() === word);

describe("answering in the row", () => {
  it("sends nothing until the second press, then exactly what was chosen", async () => {
    const page = built();
    const id = page.rows.waiting[0]!.id;
    const { host } = await mount(<MeTodayScreen token={OWN_ACCOUNT} page={page} />);
    await press(button(rowOf(host, id), "Answer"));
    await press(button(rowOf(host, id), "Not now"));
    expect(server.sent).toEqual([]);
    await press(button(rowOf(host, id), "Send my answer"));
    expect(server.sent).toEqual([{ token: OWN_ACCOUNT, opportunityId: id, answer: "not_now", reason: null, outside: false }]);
  });

  it("keeps the answered row in its place as one line, counts one fewer, and can be changed", async () => {
    const f = facts();
    const page = built(f);
    const before = page.rows.waiting.map((r) => r.id);
    const id = before[0]!;
    const { host, show } = await mount(<MeTodayScreen token={OWN_ACCOUNT} page={page} />);
    const title = host.querySelector("h1")!.textContent;
    await press(button(rowOf(host, id), "Answer"));
    await press(button(rowOf(host, id), "Interested"));
    await press(button(rowOf(host, id), "Send my answer"));
    expect(host.querySelector("h1")!.textContent).not.toBe(title);
    // The server answers again without the row among those that wait.
    const c = f.cards.find((x) => x.opportunityId === id)!;
    c.invitation = { ...c.invitation!, answer: "interested", answeredAt: `${f.today}T18:00:00Z` };
    await show(<MeTodayScreen token={OWN_ACCOUNT} page={built(f)} />);
    expect(Array.from(host.querySelectorAll("[data-row]")).map((el) => el.getAttribute("data-row"))).toEqual(before);
    expect(rowOf(host, id).textContent).toContain("You answered Interested");
    await press(button(rowOf(host, id), "Change my answer"));
    expect(button(rowOf(host, id), "Send my answer")).toBeTruthy();
  });

  it("leaves the row as it was when the answer is refused", async () => {
    const page = built();
    const id = page.rows.waiting[0]!.id;
    server.answer = { ok: false, error: "Your answer could not be saved. Please try again." };
    const { host } = await mount(<MeTodayScreen token={OWN_ACCOUNT} page={page} />);
    await press(button(rowOf(host, id), "Answer"));
    await press(button(rowOf(host, id), "Interested"));
    await press(button(rowOf(host, id), "Send my answer"));
    expect(rowOf(host, id).textContent).not.toContain("✓ Answered");
    expect(document.body.textContent).toContain("could not be saved");
  });

  it("says a found one is kept for the person alone", async () => {
    const page = built();
    const { host } = await mount(<MeTodayScreen token={OWN_ACCOUNT} page={page} />);
    await press(button(host, `Found for you ${page.rows.found.length}`));
    const id = page.rows.found[0]!.id;
    await press(button(rowOf(host, id), "Answer"));
    await press(button(rowOf(host, id), "Not for me"));
    expect(rowOf(host, id).textContent).toContain("Kept for you. No one is told.");
    expect(rowOf(host, id).textContent).toContain("It is outside my work.");
    expect(button(rowOf(host, id), "Save my answer")).toBeTruthy();
  });
});

describe("opening an opportunity", () => {
  it("each row leads to that opportunity's own page", async () => {
    const page = built();
    const id = page.rows.waiting[0]!.id;
    const { host } = await mount(<MeTodayScreen token={OWN_ACCOUNT} page={page} />);
    const hrefs = Array.from(rowOf(host, id).querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(new Set(hrefs)).toEqual(new Set([`/orbit/me/opportunities/${id}`]));
    expect(rowOf(host, id).textContent).toContain("See if it is worth it");
  });
});

describe("bookmarking in the row", () => {
  const ready: MePlan = { state: "ready", away: [], notes: new Map() };

  it("bookmarks an opportunity to pursue, says who sees it, and takes it off again", async () => {
    const page = built(withPlan(facts(), withBookmarks(ready, new Map())));
    const id = page.rows.waiting[0]!.id;
    const { host } = await mount(<MeTodayScreen token={OWN_ACCOUNT} page={page} />);
    await press(button(rowOf(host, id), "Bookmark"));
    expect(server.marks).toEqual([{ token: OWN_ACCOUNT, opportunityId: id, saved: true }]);
    expect(document.body.textContent).toContain("Your research development office can see what you bookmark.");
    const on = button(rowOf(host, id), "Bookmarked")!;
    expect(on.getAttribute("aria-pressed")).toBe("true");
    await press(on);
    expect(server.marks[1]).toEqual({ token: OWN_ACCOUNT, opportunityId: id, saved: false });
    expect(button(rowOf(host, id), "Bookmark")!.getAttribute("aria-pressed")).toBe("false");
  });

  it("offers no bookmark where bookmarks are not kept, or could not be read", async () => {
    for (const f of [facts(), withPlan(facts(), withBookmarks(ready, null))]) {
      const page = built(f);
      const { host } = await mount(<MeTodayScreen token={OWN_ACCOUNT} page={page} />);
      expect(button(rowOf(host, page.rows.waiting[0]!.id), "Bookmark")).toBeUndefined();
    }
  });
});

describe("the frame", () => {
  it("has the pages, the way back and what is private, and no My record", async () => {
    const { host } = await mount(<MeTodayScreen token={OWN_ACCOUNT} page={built()} />);
    const nav = host.querySelector('nav[aria-label="Primary"]')!;
    expect(Array.from(nav.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([["Overview", "/orbit/me/overview", null], ["Research", "/orbit/me/research", null], ["Grants", "/orbit/me/grants", null], ["Trials", "/orbit/me/trials", null], ["Collaborators", "/orbit/me/collaborators", null], ["Opportunities", "/orbit/me/opportunities", "page"]]);
    // The phone bar has the same six, three under a shorter word that is still read out in full.
    expect(Array.from(host.querySelectorAll('nav[aria-label="Primary, phone"] a')).map((a) => [a.textContent, a.getAttribute("aria-label")])).toEqual([["Overview", null], ["Research", null], ["Grants", null], ["Trials", null], ["People", "Collaborators"], ["Opportunities", null]]);
    // One page, three lists, each an address of its own.
    expect(Array.from(host.querySelectorAll("[data-views] a")).map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([["Needs you", "/orbit/me/opportunities", "page"], ["All opportunities", "/orbit/me/opportunities?view=all", null], ["Pursuing", "/orbit/me/opportunities?view=pursuing", null]]);
    await press(button(host, "More"));
    expect(Array.from(host.querySelectorAll('nav[aria-label="More of Prospera"] a')).map((a) => a.getAttribute("href"))).toEqual(["/orbit"]);
    await press(button(host.querySelector('nav[aria-label="More of Prospera"]')!, "Who sees what"));
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("Only you");
    expect(document.querySelector('[role="dialog"]')!.textContent).not.toContain("Atlas");
    expect(host.textContent).not.toContain("My record");
  });

  it("marks Grants while its page is open, and says who sees a correction where one can be made", async () => {
    server.path = "/orbit/me/grants";
    const { host } = await mount(<p>page</p>, true);
    expect(host.querySelector('nav[aria-label="Primary"] a[aria-current="page"]')!.textContent).toBe("Grants");
    // A correction goes to the Atlas team as well, and the panel has to say so.
    await press(button(host.querySelector("footer")!, "Who sees what"));
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("Your office and the Atlas team");
  });
});
