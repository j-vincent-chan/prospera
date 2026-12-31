/**
 * @vitest-environment jsdom
 *
 * The opportunity page as it is used, and the address that leads to it: an
 * answer link from the brief opens the right one with the answer chosen and
 * not sent. Everyone here is invented.
 */
import { act, isValidElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const server = vi.hoisted(() => ({ sent: [] as unknown[], answer: { ok: true } as unknown }));
// The map of My research is read on the server, by code a browser test cannot load.
vi.mock("@/lib/orbit/connections/load", () => ({ loadOwnConnections: async () => null }));
vi.mock("@/lib/orbit/coauthors/load", () => ({ loadOwnCoAuthors: async () => null }));
vi.mock("@/lib/orbit/investigator/grant-themes-load", () => ({ loadOwnPaperGrants: async () => null }));
vi.mock("@/lib/orbit/record/load", () => ({ loadRecordFacts: async () => null }));
// The page is run outside a server here, where React has no per-request cache.
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));
vi.mock("@/app/actions/orbit-investigator-actions", () => ({ answerCheckAction: async (input: unknown) => (server.sent.push(input), server.answer), answerCardAction: async (input: unknown) => (server.sent.push(input), server.answer), notMyLinkAction: async () => ({ ok: true }) }));
vi.mock("@/app/actions/auth", () => ({ signOut: async () => {} }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => "/orbit/me/opportunities/x",
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

import OwnPages from "@/app/(orbit-me)/orbit/me/[[...page]]/page";
import { MeShell } from "@/components/orbit/investigator/me-shell";
import { fixtureInvestigatorFacts } from "@/lib/orbit/fixtures/investigator";

const facts = fixtureInvestigatorFacts();
const sent = facts.cards.find((c) => c.invitation)!.opportunityId;
const found = facts.cards.find((c) => !c.invitation)!.opportunityId;
const open = (page: string[] | undefined, searchParams: Record<string, string> = {}) => OwnPages({ params: { page }, searchParams });
/** Follows the brief's link the way a browser does. */
async function follow(searchParams: Record<string, string>): Promise<ReactElement> {
  let page: string[] | undefined;
  let query = searchParams;
  // The person's own address leads to Opportunities, and Opportunities to the opportunity's own page.
  for (let hop = 0; hop < 3; hop += 1) {
    const to = await open(page, query).then((made) => made as ReactElement, (e: Error) => e.message.replace("REDIRECT ", ""));
    if (typeof to !== "string") return to;
    const url = new URL(to, "https://example.org");
    page = url.pathname.replace("/orbit/me/", "").split("/");
    query = Object.fromEntries(url.searchParams);
  }
  throw new Error("The link never arrived.");
}

beforeEach(() => {
  vi.stubEnv("ORBIT_FIXTURES", "1");
  vi.stubEnv("ORBIT_FIXTURES_INTERFACE", "orbit");
});
afterEach(() => vi.unstubAllEnvs());

async function mount(child: ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    server.sent.length = 0;
    server.answer = { ok: true };
  });
  await act(async () =>
    root.render(
      <MeShell fontVariables="font-a" fixtures={false} record={false}>
        {child}
      </MeShell>,
    ),
  );
  return host;
}
const button = (host: Element, word: string) => Array.from(host.querySelectorAll("button")).find((b) => b.textContent!.replace("✓", "").trim() === word)!;
const press = async (el: HTMLElement) => {
  await act(async () => el.click());
  await act(async () => {});
};

describe("an answer link from the brief", () => {
  it("opens the right opportunity with the answer chosen, and sends nothing until it is pressed", async () => {
    for (const [id, answer, word, send] of [[sent, "interested", "Interested", "Send my answer"], [found, "not_now", "Not now", "Save my answer"]] as const) {
      const host = await mount(await follow({ o: id, a: answer }));
      expect(host.querySelector("h1")!.textContent).toBe(facts.cards.find((c) => c.opportunityId === id)!.notice.title);
      expect(button(host, word).getAttribute("aria-pressed")).toBe("true");
      expect(host.textContent).toContain(`You chose ${word} in the email. It is not sent yet`);
      expect(server.sent).toEqual([]);
      await press(button(host, send));
      expect(server.sent).toEqual([expect.objectContaining({ token: "me", opportunityId: id, answer })]);
      server.sent.length = 0;
    }
  });

  it("naming something that is not this person's opens Today", async () => {
    expect(isValidElement(await follow({ o: "00000000-0000-4000-8000-0000000000ff", a: "interested" }))).toBe(true);
  });
});

describe("the address", () => {
  it("is a page only for this person's own opportunities", async () => {
    await expect(open(["opportunities", "00000000-0000-4000-8000-0000000000ff"])).rejects.toThrow("NOT_FOUND");
    expect(isValidElement(await open(["opportunities", sent]))).toBe(true);
  });
});

describe("the way back", () => {
  it("leads to where it was opened from", async () => {
    const back = async (searchParams: Record<string, string>) => (await mount((await open(["opportunities", sent], searchParams)) as ReactElement)).querySelector("article a")!;
    expect((await back({})).getAttribute("href")).toBe("/orbit/me/opportunities");
    expect((await back({ from: "list" })).getAttribute("href")).toBe("/orbit/me/opportunities?view=all");
    expect((await back({ from: "pursuits" })).getAttribute("href")).toBe("/orbit/me/opportunities?view=pursuing");
    expect((await back({ from: "https://example.org" })).getAttribute("href")).toBe("/orbit/me/opportunities");
  });
});

describe("the page", () => {
  it("lists six checks, says which are questions, and marks Opportunities; without their plans kept there is no way to answer them", async () => {
    const host = await mount((await open(["opportunities", sent], { plan: "off" })) as ReactElement);
    expect(host.querySelectorAll("[data-check]")).toHaveLength(6);
    expect(host.querySelector('[data-check="room"]')!.getAttribute("data-status")).toBe("yours");
    expect(host.querySelectorAll("[data-check] button")).toHaveLength(0);
    expect(host.querySelector('nav[aria-label="Primary"] a[aria-current="page"]')!.textContent).toBe("Opportunities");
    expect(host.textContent).toContain("Opening this page tells no one.");
  });

  it("takes yes or no on a question, for them alone, and nothing on what is settled", async () => {
    const host = await mount((await open(["opportunities", sent])) as ReactElement);
    const room = host.querySelector('[data-check="room"]')!;
    await press(button(room, "Yes"));
    expect(server.sent).toEqual([{ token: "me", opportunityId: sent, code: "room", answer: "yes" }]);
    for (const c of Array.from(host.querySelectorAll('[data-check]:not([data-status="yours"])'))) expect(c.querySelectorAll("button")).toHaveLength(0);
    expect(host.textContent).toContain("only you see what you say");
  });

  it("asks for a day only with “Not now”, says who will see it, and sends it with the answer", async () => {
    const host = await mount((await open(["opportunities", sent], { a: "not_now" })) as ReactElement);
    const at = () => host.querySelector<HTMLInputElement>('input[type="date"]')!;
    const first = at().min;
    expect(host.textContent).toMatch(/will see this day with your answer\. No email is sent\./);
    const type = (v: string) => act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(at(), v); at().dispatchEvent(new Event("input", { bubbles: true })); });
    await type("2026-12-01");
    expect((button(host, "Send my answer") as HTMLButtonElement).disabled).toBe(true);
    await press(button(host, "Interested"));
    expect(host.querySelector('input[type="date"]')).toBeNull();
    await press(button(host, "Not now"));
    await type(first);
    await press(button(host, "Send my answer"));
    expect(server.sent).toEqual([expect.objectContaining({ answer: "not_now", bringBackOn: first })]);
  });

  it("keeps the reason and “outside my work” on something nobody sent", async () => {
    const host = await mount((await open(["opportunities", found])) as ReactElement);
    await press(button(host, "Not for me"));
    expect(host.querySelector("textarea")).toBeTruthy();
    expect(host.textContent).toContain("It is outside my work.");
    expect(host.textContent).toContain("Kept for you. No one is told.");
  });

  it("an answer that is refused leaves the choices open", async () => {
    const host = await mount((await open(["opportunities", sent], { a: "interested" })) as ReactElement);
    server.answer = { ok: false, error: "Your answer could not be saved. Please try again." };
    await press(button(host, "Send my answer"));
    expect(button(host, "Send my answer")).toBeTruthy();
    expect(document.body.textContent).toContain("could not be saved");
  });
});
