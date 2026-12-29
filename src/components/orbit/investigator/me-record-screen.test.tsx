/**
 * @vitest-environment jsdom
 *
 * My record in the Investigator view: what it says before anything is saved,
 * what it sends when something is, and undoing a change in its own row. Everyone here is invented.
 */
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, onTestFinished, vi } from "vitest";

const server = vi.hoisted(() => ({ saved: [] as unknown[], undone: [] as unknown[], answer: { ok: true, id: "11111111-1111-4111-8111-111111111111" } as unknown, toasts: [] as Array<{ message: string; action?: { label: string; onClick: () => void } }>, refreshed: 0 }));
vi.mock("@/app/actions/orbit-record-actions", () => ({
  saveCorrectionAction: async (input: unknown) => (server.saved.push(input), server.answer),
  undoCorrectionAction: async (input: unknown) => (server.undone.push(input), { ok: true }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => (server.refreshed += 1) }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/components/orbit/orbit-toast", () => ({ useOrbitToast: () => (t: { message: string }) => server.toasts.push(t) }));

import { MeRecordScreen } from "@/components/orbit/investigator/me-record-screen";
import { fixtureRecordFacts } from "@/lib/orbit/fixtures/record";
import { buildMeRecord } from "@/lib/orbit/investigator/me-record";

const TOKEN = "me";
const page = (over: Parameters<typeof fixtureRecordFacts>[0] = {}, more: Partial<ReturnType<typeof fixtureRecordFacts>> = {}) => buildMeRecord({ ...fixtureRecordFacts(over), ...more }, "ucsf");

async function mount(child: ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    server.saved.length = 0;
    server.undone.length = 0;
    server.toasts.length = 0;
    server.answer = { ok: true, id: "11111111-1111-4111-8111-111111111111" };
  });
  await act(async () => root.render(child));
  return host;
}
const press = async (el: Element | null | undefined) => {
  if (!el) throw new Error("nothing to press");
  await act(async () => (el as HTMLElement).click());
  await act(async () => {});
};
const button = (host: Element, word: string, within: string = "body") => Array.from((within === "body" ? host : host.querySelector(within)!).querySelectorAll("button")).find((b) => b.textContent?.replace(/:.*$/, "").trim() === word);
const type = async (el: Element | null, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el!.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const submit = async (form: Element | null) => {
  await act(async () => form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await act(async () => {});
};
const AWARD = '[data-record-row="fixture-award-maya"]';

const open = (over: Parameters<typeof page>[0] = {}, more: Parameters<typeof page>[1] = {}) => mount(<MeRecordScreen token={TOKEN} page={page(over, more)} />);
const UNDO_ID = "11111111-1111-4111-8111-111111111111";

describe("the page", () => {
  it("opens on the grants with nothing filled in, and says what Today shows from them", async () => {
    const host = await open();
    expect(host.querySelector("h1")!.textContent).toBe("Is your record right?");
    expect(host.querySelectorAll("[data-record-row]")).toHaveLength(2);
    expect(host.querySelector("[data-record-fix]")).toBeNull();
    expect(Array.from(host.querySelectorAll("[data-funding-line]")).map((l) => l.getAttribute("data-funding-line"))).toEqual(["renewal", "grant:fixture-award-maya", "grant:fixture-award-maya-2022"]);
    expect(host.querySelector('a[href="/orbit/me"]')).not.toBeNull();
  });

  it("finds a paper by words from its title, and says so when nothing matches", async () => {
    const host = await open();
    await press(button(host, "Papers86"));
    expect(host.querySelectorAll("[data-record-row]")).toHaveLength(10);
    expect(host.querySelector("[data-record-funding]")).toBeNull();
    await press(button(host, "Show 20 more"));
    expect(host.querySelectorAll("[data-record-row]")).toHaveLength(30);
    await type(host.querySelector('input[type="search"]'), "no such paper anywhere");
    expect(host.querySelector('[role="status"]')!.textContent).toMatch(/Nothing on your list matches that/);
  });

  it.each([["none", /Atlas does not hold a record for you yet/], ["unread", /could not be read just now/]])("?record=%s says why there is nothing to correct", async (look, said) => {
    const host = await open({ look });
    expect(host.querySelector("[data-record-none]")!.textContent).toMatch(said);
    expect(host.querySelector("[data-record-list]")).toBeNull();
  });

  it("offers no way to save where changes cannot be kept", async () => {
    const host = await open({ look: "unkept" });
    expect(host.querySelectorAll("[data-record-row]")).toHaveLength(2);
    expect(button(host, "Fix")).toBeUndefined();
    expect(button(host, "Add a missing grant")).toBeUndefined();
    expect(host.textContent).toMatch(/Changes cannot be saved just now/);
  });
});

describe("fixing a record in its row", () => {
  it("says what the source says, what the change moves, that matching does not change, and who sees it, before Save can be pressed", async () => {
    const host = await open();
    await press(button(host, "Fix", AWARD));
    const form = host.querySelector(`${AWARD} [data-record-fix]`)!;
    expect(button(form, "Save this change")).toBeUndefined();
    await press(button(form, "The end date"));
    for (const said of [/NIH says: August 31, 2027\./, /The funding bar on your Today and your career line move/, /The notices suggested for you do not change until Atlas accepts it/, /Fixtures team and the Atlas team.*Nobody else does/]) expect(form.textContent).toMatch(said);
    expect((form.querySelector('input[type="date"]') as HTMLInputElement).value).toBe("2027-08-31");
    expect((button(form, "Save this change") as HTMLButtonElement).disabled).toBe(true);
  });

  it("sends the record, the field and the answer and nothing else, closes, reads the page again, and offers Undo", async () => {
    const host = await open();
    const refreshed = server.refreshed;
    await press(button(host, "Fix", AWARD));
    const form = host.querySelector("[data-record-fix]")!;
    await press(button(form, "The end date"));
    await type(form.querySelector('input[type="date"]'), "2028-08-31");
    await submit(form);
    expect(server.saved).toEqual([{ token: "me", kind: "grant", key: "fixture-award-maya", field: "end_date", value: "2028-08-31", note: null }]);
    expect(server.toasts[0]!.message).toBe("Saved. Today and My research use it now.");
    expect(server.refreshed).toBe(refreshed + 1);
    expect(host.querySelector("[data-record-fix]")).toBeNull();
    await act(async () => new Promise((done) => setTimeout(done, 5)));
    expect(document.activeElement?.textContent).toMatch(/^Fix/);
    await act(async () => server.toasts[0]!.action!.onClick());
    await act(async () => {});
    expect(server.undone).toEqual([{ token: "me", id: UNDO_ID }]);
  });

  it("offers the answers a field takes, and a note alone changes nothing yet", async () => {
    const host = await open();
    await press(button(host, "Fix", AWARD));
    const form = host.querySelector("[data-record-fix]")!;
    await press(button(form, "How it is counted"));
    expect((Array.from(form.querySelectorAll('input[type="radio"]')) as HTMLInputElement[]).map((r) => [r.value, r.disabled])).toEqual([["own", true], ["shared", false]]);
    await press(button(form, "Something else"));
    await submit(form);
    expect(server.saved).toEqual([]);
    await type(form.querySelector("textarea"), "The title is out of date.");
    await submit(form);
    expect(server.saved).toEqual([{ token: "me", kind: "grant", key: "fixture-award-maya", field: "other", value: null, note: "The title is out of date." }]);
    expect(server.toasts[0]!.message).toMatch(/Nothing on your pages changes until/);
  });

  it("shows a refusal as it came, and keeps the form open", async () => {
    server.answer = { ok: false, error: "That year does not look right for an end date." };
    const host = await open();
    await press(button(host, "Fix", AWARD));
    const form = host.querySelector("[data-record-fix]")!;
    await press(button(form, "The end date"));
    await type(form.querySelector('input[type="date"]'), "2090-08-31");
    await submit(form);
    expect(server.toasts[0]!.message).toBe("That year does not look right for an end date.");
    expect(host.querySelector("[data-record-fix]")).not.toBeNull();
  });

  it("asks for a missing record by what identifies it", async () => {
    const host = await open();
    await press(button(host, "Studies1"));
    await press(button(host, "Add a missing study"));
    const form = host.querySelector("[data-record-add]")!;
    expect(form.textContent).toMatch(/NCT followed by eight digits/);
    await type(form.querySelector('input[type="text"]'), " NCT00000099 ");
    await submit(form);
    expect(server.saved).toEqual([{ token: "me", kind: "trial", key: null, field: "add", value: "NCT00000099", note: null }]);
  });
});

describe("changes already made", () => {
  it("show in their row with Undo, and what they moved on Today", async () => {
    const host = await open({ changes: true });
    expect(host.querySelector(`${AWARD} [data-record-made]`)!.textContent).toContain("Your change, Dec 21. The end date: August 31, 2028. NIH says: August 31, 2027.");
    expect(host.querySelector('[data-funding-line="renewal"]')!.textContent).toContain("Not shown · before your changes: March 5, 2027");
    await press(button(host, "Undo", AWARD));
    expect(server.undone).toEqual([{ token: "me", id: "fixture-change-1" }]);
  });

  it("a paper that is not theirs is struck out, with Undo and no Fix", async () => {
    const host = await open({ changes: true });
    await press(button(host, "Papers86"));
    await type(host.querySelector('input[type="search"]'), "new models regulation 2010");
    const gone = host.querySelector('[data-record-row="fixture-maya-0-02"]')!;
    expect(gone.textContent).toContain("Paper marked as not yours.");
    expect(button(gone, "Fix")).toBeUndefined();
    expect(button(gone, "Undo")).toBeDefined();
  });

  it("are all listed, with Undo only where one still stands", async () => {
    const host = await open({ changes: true });
    await press(button(host, "Your changes5"));
    const changes = Array.from(host.querySelectorAll("[data-record-change]"));
    expect(changes.map((c) => [c.getAttribute("data-record-change"), Boolean(button(c, "Undo"))])).toEqual([["saved", true], ["saved", true], ["saved", true], ["declined", false], ["undone", false]]);
  });
});
