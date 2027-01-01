/**
 * @vitest-environment jsdom
 *
 * Correcting your own record where it is listed: the grants under Funding,
 * and the studies and the papers under Research. What a
 * form says before anything is saved, what it sends when something is, and
 * undoing a change beside its row. Everyone here is invented.
 */
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const server = vi.hoisted(() => ({ saved: [] as unknown[], undone: [] as unknown[], answer: { ok: true, id: "11111111-1111-4111-8111-111111111111" } as unknown, toasts: [] as Array<{ message: string; action?: { label: string; onClick: () => void } }>, refreshed: 0 }));
vi.mock("@/app/actions/orbit-record-actions", () => ({
  saveCorrectionAction: async (input: unknown) => (server.saved.push(input), server.answer),
  undoCorrectionAction: async (input: unknown) => (server.undone.push(input), { ok: true }),
}));
vi.mock("@/lib/orbit/record/load", () => ({ loadRecordFacts: async () => null }));
vi.mock("@/lib/orbit/connections/load", () => ({ loadOwnConnections: async () => null }));
vi.mock("@/lib/orbit/coauthors/load", () => ({ loadOwnCoAuthors: async () => null }));
vi.mock("@/lib/orbit/investigator/grant-themes-load", () => ({ loadOwnPaperGrants: async () => null }));
vi.mock("@/lib/orbit/investigator/evidence-load", () => ({ loadOwnEvidenceFor: async () => null }));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));
vi.mock("@/app/actions/orbit-investigator-actions", () => ({}));
vi.mock("@/app/actions/orbit-own-connections-actions", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => (server.refreshed += 1), replace: () => {} }),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/components/orbit/orbit-toast", () => ({ useOrbitToast: () => (t: { message: string }) => server.toasts.push(t) }));

import OwnPages from "@/app/(orbit-me)/orbit/me/[[...page]]/page";
import { RecordEditor } from "@/components/orbit/investigator/me-record-edit";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";

const page = (section: string, searchParams: Record<string, string> = {}) => OwnPages({ params: { page: [section] }, searchParams }) as Promise<ReactElement>;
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
    server.saved.length = 0;
    server.undone.length = 0;
    server.toasts.length = 0;
    server.answer = { ok: true, id: "11111111-1111-4111-8111-111111111111" };
  });
  await act(async () => root.render(<OrbitSurfaceProvider fontVariables="font-a">{child}</OrbitSurfaceProvider>));
  return host;
}
const open = async (section: string, searchParams: Record<string, string> = {}) => mount(await page(section, searchParams));
/** Research draws its themes with code that is loaded when the section opens. */
const openResearch = async (searchParams: Record<string, string> = {}) => {
  const host = await open("research", searchParams);
  await act(async () => void (await import("@/components/orbit/people/person-research")));
  await act(async () => {});
  return host;
};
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
const AWARD = '[data-award="fixture-award-maya"]';
const UNDER = '[data-edit-under="fixture-award-maya"]';
const UNDO_ID = "11111111-1111-4111-8111-111111111111";

describe("Funding", () => {
  it("has Fix beside each grant, with nothing open, and says what Opportunities shows from them", async () => {
    const host = await open("grants");
    expect(host.querySelectorAll("[data-award]")).toHaveLength(2);
    expect(host.querySelectorAll("[data-award] [data-fix]")).toHaveLength(2);
    expect(host.querySelector("[data-record-fix]")).toBeNull();
    expect(host.querySelector("[data-edit-under]")).toBeNull();
    expect(Array.from(host.querySelectorAll("[data-funding-line]")).map((l) => l.getAttribute("data-funding-line"))).toEqual(["renewal", "grant:fixture-award-maya", "grant:fixture-award-maya-2022"]);
    expect(host.querySelector('[data-record-funding] a[href="/orbit/me/opportunities"]')!.textContent).toBe("See it on Opportunities");
    // The studies are corrected on their own page.
    expect(host.querySelector("[data-trial]")).toBeNull();
    expect(host.querySelector('[data-record-edit="grant"]')).not.toBeNull();
  });

  it.each([["none"], ["unread"]])("?record=%s has nothing to correct", async (look) => {
    const host = await open("grants", { record: look });
    expect(host.querySelector('[data-record="none"]')).not.toBeNull();
    expect(host.querySelector("[data-record-edit]")).toBeNull();
    expect(button(host, "Fix")).toBeUndefined();
  });

  it("offers no way to save where changes cannot be kept", async () => {
    const host = await open("grants", { record: "unkept" });
    expect(host.querySelectorAll("[data-award]")).toHaveLength(2);
    expect(button(host, "Fix")).toBeUndefined();
    expect(button(host, "Add a missing grant")).toBeUndefined();
    expect(host.textContent).toMatch(/Changes cannot be saved just now/);
  });

  it("My record has no address any more", async () => {
    await expect(page("record")).rejects.toThrow("NOT_FOUND");
  });
});

describe("fixing a record beside its row", () => {
  it("says what the source says, what the change moves, that matching does not change, and who sees it, before Save can be pressed", async () => {
    const host = await open("grants");
    await press(button(host, "Fix", AWARD));
    const form = host.querySelector(`${UNDER} [data-record-fix]`)!;
    expect(button(form, "Save this change")).toBeUndefined();
    await press(button(form, "The end date"));
    for (const said of [/NIH says: August 31, 2027\./, /The funding bar on Opportunities and your career line move/, /The notices suggested for you do not change until Atlas accepts it/, /Fixtures team and the Atlas team.*Nobody else does/]) expect(form.textContent).toMatch(said);
    expect((form.querySelector('input[type="date"]') as HTMLInputElement).value).toBe("2027-08-31");
    expect((button(form, "Save this change") as HTMLButtonElement).disabled).toBe(true);
  });

  it("sends the record, the field and the answer and nothing else, closes, reads the page again, and offers Undo", async () => {
    const host = await open("grants");
    const refreshed = server.refreshed;
    await press(button(host, "Fix", AWARD));
    const form = host.querySelector("[data-record-fix]")!;
    await press(button(form, "The end date"));
    await type(form.querySelector('input[type="date"]'), "2028-08-31");
    await submit(form);
    expect(server.saved).toEqual([{ token: "me", kind: "grant", key: "fixture-award-maya", field: "end_date", value: "2028-08-31", note: null }]);
    expect(server.toasts[0]!.message).toBe("Saved. Opportunities and your Funding page use it now.");
    expect(server.refreshed).toBe(refreshed + 1);
    expect(host.querySelector("[data-record-fix]")).toBeNull();
    await act(async () => new Promise((done) => setTimeout(done, 5)));
    expect(document.activeElement?.textContent).toMatch(/^Fix/);
    await act(async () => server.toasts[0]!.action!.onClick());
    await act(async () => {});
    expect(server.undone).toEqual([{ token: "me", id: UNDO_ID }]);
  });

  it("offers the answers a field takes, and a note alone changes nothing yet", async () => {
    const host = await open("grants");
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
    const host = await open("grants");
    await press(button(host, "Fix", AWARD));
    const form = host.querySelector("[data-record-fix]")!;
    await press(button(form, "The end date"));
    await type(form.querySelector('input[type="date"]'), "2090-08-31");
    await submit(form);
    expect(server.toasts[0]!.message).toBe("That year does not look right for an end date.");
    expect(host.querySelector("[data-record-fix]")).not.toBeNull();
  });

  it("opens one form at a time", async () => {
    const host = await open("grants");
    await press(button(host, "Fix", AWARD));
    await press(button(host, "Fix", '[data-award="fixture-award-maya-2022"]'));
    expect(Array.from(host.querySelectorAll("[data-edit-under]")).map((r) => r.getAttribute("data-edit-under"))).toEqual(["fixture-award-maya-2022"]);
    await press(button(host, "Close", '[data-award="fixture-award-maya-2022"]'));
    expect(host.querySelector("[data-record-fix]")).toBeNull();
  });
});

describe("Clinical trials, on Research", () => {
  it("has Fix beside each study, and asks for a missing one by what identifies it", async () => {
    const host = await openResearch();
    expect(host.querySelectorAll("[data-trial] [data-fix]")).toHaveLength(host.querySelectorAll("[data-trial]").length);
    expect(host.querySelector("[data-award]")).toBeNull();
    expect(host.querySelector("[data-record-funding]")).toBeNull();
    await press(button(host, "Add a missing study"));
    const form = host.querySelector("[data-record-add]")!;
    expect(form.textContent).toMatch(/NCT followed by eight digits/);
    await type(form.querySelector('input[type="text"]'), " NCT00000099 ");
    await submit(form);
    expect(server.saved).toEqual([{ token: "me", kind: "trial", key: null, field: "add", value: "NCT00000099", note: null }]);
  });

  it("lists what was asked for here, and not the changes to grants or papers", async () => {
    const host = await openResearch({ changes: "1" });
    const changes = Array.from(host.querySelectorAll('[data-record-edit="trial"] [data-record-change]'));
    expect(changes).toHaveLength(1);
    expect(changes[0]!.textContent).toContain("NCT00000099");
    // Papers and studies are corrected on the same page, and what a change does is said once, at its end.
    expect(host.querySelectorAll("[data-record-steps]")).toHaveLength(1);
    expect(host.querySelector('[data-record-edit="trial"] [data-record-steps]')).not.toBeNull();
  });
});

describe("Research", () => {
  it("has Fix beside each paper in the list, and sends that paper", async () => {
    const host = await openResearch();
    const rows = Array.from(host.querySelectorAll("[data-paper]"));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.querySelector("[data-fix]"))).toBe(true);
    const first = rows[0]!;
    const pmid = first.getAttribute("data-paper")!;
    await press(first.querySelector("[data-fix]"));
    const form = host.querySelector(`[data-edit-under="${pmid}"] [data-record-fix]`)!;
    await press(button(form, "It is not mine"));
    expect(form.textContent).toMatch(/This paper stops being counted as yours/);
    await submit(form);
    expect(server.saved).toEqual([{ token: "me", kind: "paper", key: pmid, field: "not_mine", value: null, note: null }]);
    expect(server.toasts[0]!.message).toBe("Saved. Your Research page uses it now.");
    expect(button(host, "Add a missing paper")).toBeDefined();
  });

  it("a paper that is not theirs leaves the list, and stays under their changes with Undo", async () => {
    const host = await openResearch({ changes: "1" });
    await press(host.querySelector('[data-set="all"]'));
    expect(host.querySelector('[data-paper="fixture-maya-0-02"]')).toBeNull();
    const changes = Array.from(host.querySelectorAll('[data-record-edit="paper"] [data-record-change]'));
    expect(changes.map((c) => [c.getAttribute("data-record-change"), Boolean(button(c, "Undo"))])).toEqual([["saved", true], ["undone", false]]);
    expect(changes[0]!.textContent).toContain("is not yours");
    await press(button(changes[0]!, "Undo"));
    expect(server.undone).toEqual([{ token: "me", id: "fixture-change-2" }]);
  });
});

describe("changes already made", () => {
  it("show under their row with Undo, and what they moved on Opportunities", async () => {
    const host = await open("grants", { changes: "1" });
    expect(host.querySelector(`${UNDER} [data-record-made]`)!.textContent).toContain("The end date: August 31, 2028. NIH says: August 31, 2027.");
    expect(host.querySelector(`${AWARD} [data-corrected]`)!.textContent).toContain("Your change");
    expect(host.querySelector('[data-funding-line="renewal"]')!.textContent).toContain("Not shown · before your changes: March 5, 2027");
    await press(button(host, "Undo", UNDER));
    expect(server.undone).toEqual([{ token: "me", id: "fixture-change-1" }]);
  });

  it("are listed under the section they belong to, with Undo only where one still stands", async () => {
    const host = await open("grants", { changes: "1" });
    const changes = Array.from(host.querySelectorAll('[data-record-edit="grant"] [data-record-change]'));
    expect(changes.map((c) => [c.getAttribute("data-record-change"), Boolean(button(c, "Undo"))])).toEqual([["saved", true], ["declined", false]]);
  });
});

describe("where correcting is not on", () => {
  it("the table is as it always was: nothing is handed to it", async () => {
    const seen: unknown[] = [];
    const host = await mount(<RecordEditor token="me" page={null} kind="grant">{(edit, after) => (seen.push(edit, after), <p>table</p>)}</RecordEditor>);
    expect(seen).toEqual([undefined, null]);
    expect(host.textContent).toBe("table");
  });
});
