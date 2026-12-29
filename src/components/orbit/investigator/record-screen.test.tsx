/**
 * @vitest-environment jsdom
 *
 * The investigator's "Your record" screen: what it says before anything is
 * saved, what it sends when something is, and that the tab for it shows
 * only where the page is on. Everyone here is invented.
 */
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, onTestFinished, vi } from "vitest";

const server = vi.hoisted(() => ({ saved: [] as unknown[], undone: [] as unknown[], answer: { ok: true, id: "11111111-1111-4111-8111-111111111111" } as unknown, toasts: [] as Array<{ message: string; action?: { label: string; onClick: () => void } }>, refreshed: 0 }));
vi.mock("@/app/actions/orbit-record-actions", () => ({
  saveCorrectionAction: async (input: unknown) => (server.saved.push(input), server.answer),
  undoCorrectionAction: async (input: unknown) => (server.undone.push(input), { ok: true }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => (server.refreshed += 1) }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/components/orbit/orbit-toast", () => ({ useOrbitToast: () => (t: { message: string }) => server.toasts.push(t) }));

import { InvestigatorNav } from "@/components/orbit/investigator/investigator-nav";
import { RecordScreen } from "@/components/orbit/investigator/record-screen";
import { fixtureRecordFacts } from "@/lib/orbit/fixtures/record";
import { buildRecordPage } from "@/lib/orbit/record/model";

const TOKEN = "t".repeat(43);
const page = (over: Parameters<typeof fixtureRecordFacts>[0] = {}, more: Partial<ReturnType<typeof fixtureRecordFacts>> = {}) => buildRecordPage({ ...fixtureRecordFacts(over), ...more });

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

describe("the page", () => {
  it("opens on the grants, says who sees a change, and nothing is filled in", async () => {
    const host = await mount(<RecordScreen token={TOKEN} page={page()} />);
    expect(host.querySelector("h1")!.textContent).toBe("Is your record right?");
    expect(host.querySelector("[data-record-who]")!.textContent).toMatch(/Fixtures team, the office that sent you this link, and the Atlas team/);
    expect(host.querySelector('[data-record-list="grant"]')).not.toBeNull();
    expect(host.querySelectorAll("[data-record-row]")).toHaveLength(2);
    expect(host.querySelector("[data-record-fix]")).toBeNull();
    expect(Array.from(host.querySelectorAll('[role="group"] button')).map((b) => b.textContent)).toEqual(["Papers86", "Grants2", "Studies1", "Your changes0"]);
  });

  it("shows ten papers and brings twenty more when asked", async () => {
    const host = await mount(<RecordScreen token={TOKEN} page={page()} />);
    await press(button(host, "Papers86"));
    expect(host.querySelectorAll("[data-record-row]")).toHaveLength(10);
    expect(host.textContent).toContain("Showing 10 of 86");
    await press(button(host, "Show 20 more"));
    expect(host.querySelectorAll("[data-record-row]")).toHaveLength(30);
  });

  it("finds a paper by words from its title, and says so when nothing matches", async () => {
    const host = await mount(<RecordScreen token={TOKEN} page={page()} />);
    // Two awards need no search box.
    expect(host.querySelector('input[type="search"]')).toBeNull();
    await press(button(host, "Papers86"));
    await type(host.querySelector('input[type="search"]'), "no such paper anywhere");
    expect(host.querySelectorAll("[data-record-row]")).toHaveLength(0);
    expect(host.querySelector('[role="status"]')!.textContent).toMatch(/Nothing on your list matches that/);
  });

  it("says there is nothing to correct for a person Atlas does not hold", async () => {
    const host = await mount(<RecordScreen token={TOKEN} page={page({ person: "theo" })} />);
    expect(host.querySelector("[data-record-none]")!.textContent).toMatch(/Atlas does not hold a record for you yet/);
    expect(host.querySelector("[data-record-list]")).toBeNull();
    expect(button(host, "Fix")).toBeUndefined();
  });

  it("offers no way to save where changes cannot be kept", async () => {
    const host = await mount(<RecordScreen token={TOKEN} page={page({}, { corrections: null })} />);
    expect(host.querySelectorAll("[data-record-row]")).toHaveLength(2);
    expect(button(host, "Fix")).toBeUndefined();
    expect(button(host, "Add a grant")).toBeUndefined();
    expect(host.textContent).toMatch(/Changes cannot be saved just now/);
  });
});

describe("fixing a record", () => {
  it("says what the source says, what the change affects and who sees it, before Save can be pressed", async () => {
    const host = await mount(<RecordScreen token={TOKEN} page={page()} />);
    await press(button(host, "Fix", AWARD));
    const form = host.querySelector("[data-record-fix]")!;
    expect(Array.from(form.querySelectorAll("fieldset button")).map((b) => b.textContent)).toEqual(["The end date", "My part", "How it is counted", "It is not mine", "Something else"]);
    expect((button(form, "Save") as HTMLButtonElement).disabled).toBe(true);

    await press(button(form, "The end date"));
    expect(form.textContent).toContain("NIH says: August 31, 2027.");
    expect(form.textContent).toMatch(/Your funding dates move/);
    expect(form.textContent).toMatch(/The notices suggested for you do not change until Atlas accepts it/);
    expect(form.textContent).toMatch(/Who sees a change you make: Fixtures team/);
    // The date starts from the one on the record, so Save waits for a different one.
    expect((form.querySelector('input[type="date"]') as HTMLInputElement).value).toBe("2027-08-31");
    expect((button(form, "Save") as HTMLButtonElement).disabled).toBe(true);
  });

  it("sends the record, the field and the answer, and nothing that says who the person is", async () => {
    const host = await mount(<RecordScreen token={TOKEN} page={page()} />);
    await press(button(host, "Fix", AWARD));
    const form = host.querySelector("[data-record-fix]")!;
    await press(button(form, "The end date"));
    await type(form.querySelector('input[type="date"]'), "2028-08-31");
    await type(form.querySelector("textarea"), "An approved extension.");
    await submit(form);
    expect(server.saved).toEqual([{ token: TOKEN, kind: "grant", key: "fixture-award-maya", field: "end_date", value: "2028-08-31", note: "An approved extension." }]);
    expect(server.toasts[0]!.message).toBe("Saved. Your page shows it now, marked as your change.");
    expect(host.querySelector("[data-record-fix]")).toBeNull();
    // The toast's Undo undoes that change.
    await act(async () => server.toasts[0]!.action!.onClick());
    await act(async () => {});
    expect(server.undone).toEqual([{ token: TOKEN, id: "11111111-1111-4111-8111-111111111111" }]);
  });

  it("offers the answers a field takes, and not the one the record already holds", async () => {
    const host = await mount(<RecordScreen token={TOKEN} page={page()} />);
    await press(button(host, "Fix", AWARD));
    const form = host.querySelector("[data-record-fix]")!;
    await press(button(form, "How it is counted"));
    const radios = Array.from(form.querySelectorAll('input[type="radio"]')) as HTMLInputElement[];
    expect(radios.map((r) => [r.value, r.disabled])).toEqual([["own", true], ["shared", false]]);
    expect(form.textContent).toContain("(what it says now)");
    await press(radios[1]);
    await submit(form);
    expect(server.saved).toEqual([{ token: TOKEN, kind: "grant", key: "fixture-award-maya", field: "counted_as", value: "shared", note: null }]);
  });

  it("“It is not mine” needs no answer, and “Something else” needs words and says nothing changes yet", async () => {
    const host = await mount(<RecordScreen token={TOKEN} page={page()} />);
    await press(button(host, "Fix", AWARD));
    let form = host.querySelector("[data-record-fix]")!;
    await press(button(form, "Something else"));
    expect(form.textContent).toMatch(/Nothing on your page changes until someone on the Atlas team has looked at it/);
    expect((button(form, "Save") as HTMLButtonElement).disabled).toBe(true);
    await submit(form);
    expect(server.saved).toEqual([]);
    await type(form.querySelector("textarea"), "The title is out of date.");
    await submit(form);
    expect(server.saved).toEqual([{ token: TOKEN, kind: "grant", key: "fixture-award-maya", field: "other", value: null, note: "The title is out of date." }]);
    expect(server.toasts[0]!.message).toMatch(/Nothing on your page changes until/);

    await press(button(host, "Fix", AWARD));
    form = host.querySelector("[data-record-fix]")!;
    await press(button(form, "It is not mine"));
    expect(form.textContent).toContain("You are saying this grant is not yours.");
    await submit(form);
    expect(server.saved[1]).toEqual({ token: TOKEN, kind: "grant", key: "fixture-award-maya", field: "not_mine", value: null, note: null });
  });

  it("shows a refusal as it came, and keeps the form open", async () => {
    server.answer = { ok: false, error: "That is what your record already says, so nothing was changed." };
    const host = await mount(<RecordScreen token={TOKEN} page={page()} />);
    await press(button(host, "Fix", AWARD));
    const form = host.querySelector("[data-record-fix]")!;
    await press(button(form, "The end date"));
    await type(form.querySelector('input[type="date"]'), "2028-08-31");
    await submit(form);
    expect(server.toasts[0]!.message).toBe("That is what your record already says, so nothing was changed.");
    expect(host.querySelector("[data-record-fix]")).not.toBeNull();
  });

  it("asks for a missing record by what identifies it", async () => {
    const host = await mount(<RecordScreen token={TOKEN} page={page()} />);
    await press(button(host, "Studies1"));
    await press(button(host, "Add a study"));
    const form = host.querySelector("[data-record-add]")!;
    expect(form.textContent).toMatch(/NCT followed by eight digits/);
    expect(form.textContent).toMatch(/Nothing on your page changes until/);
    await type(form.querySelector('input[type="text"]'), " NCT00000099 ");
    await submit(form);
    expect(server.saved).toEqual([{ token: TOKEN, kind: "trial", key: null, field: "add", value: "NCT00000099", note: null }]);
  });
});

describe("your changes", () => {
  it("marks a changed record, strikes out one that is not theirs, and lists every change with Undo where it still stands", async () => {
    const host = await mount(<RecordScreen token={TOKEN} page={page({ changes: true })} />);
    expect(host.querySelector(`${AWARD} [data-record-mark]`)!.textContent).toBe("Your change, Dec 21");
    await press(button(host, "Papers86"));
    // An older paper is not among the first ten: it is found by its title.
    expect(host.querySelector('[data-record-row="fixture-maya-0-02"]')).toBeNull();
    await type(host.querySelector('input[type="search"]'), "new models regulation 2010");
    expect(host.querySelectorAll("[data-record-row]")).toHaveLength(1);
    const gone = host.querySelector('[data-record-row="fixture-maya-0-02"]')!;
    expect(gone.querySelector("[data-record-mark]")!.textContent).toBe("You said this is not yours. Your change, Dec 19.");
    expect(button(gone, "Fix")).toBeUndefined();
    await press(button(gone, "See your changes"));
    const changes = Array.from(host.querySelectorAll("[data-record-change]"));
    expect(changes.map((c) => c.getAttribute("data-record-change"))).toEqual(["saved", "saved", "saved", "declined", "undone"]);
    expect(changes.map((c) => Boolean(button(c, "Undo")))).toEqual([true, true, true, false, false]);
    await press(button(changes[0]!, "Undo"));
    expect(server.undone).toEqual([{ token: TOKEN, id: "fixture-change-1" }]);
  });
});

describe("the way to the page", () => {
  const nav = (record: boolean) => renderToStaticMarkup(<InvestigatorNav token={TOKEN} active="research" fixturesNote={null} record={record} />);
  it("is a tab beside My research only where the page is on", () => {
    expect(nav(true)).toContain(`href="/i/${TOKEN}/record"`);
    expect(nav(true)).toContain("Your record");
    expect(nav(false)).not.toContain("record");
  });
});
