/**
 * @vitest-environment jsdom
 *
 * People and one person in Orbit: what the server's render says with no
 * canvas at all, and what the list's search box, the notes form and a row's
 * message button do, with the actions stood in for. Every person and notice
 * here is invented.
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

vi.mock("@/app/actions/orbit-people-actions", () => ({
  addPersonNoteAction: stand("add"),
  removePersonNoteAction: stand("remove"),
  restorePersonNoteAction: stand("restore"),
  logPersonCallAction: stand("call"),
}));
vi.mock("@/app/actions/orbit-write-actions", async () => {
  const { fixtureWriteFacts } = await import("@/lib/orbit/fixtures/write");
  const { buildComposer } = await import("@/lib/orbit/write/model");
  return {
    openComposerAction: async (input: { opportunityId: string; people: string[] }) => (world.calls.push(["open", input]), { ok: true, composer: buildComposer(fixtureWriteFacts(input.opportunityId, input.people)!) }),
    sendMessageAction: stand("send"),
    sendFollowUpAction: stand("reply"),
    recordAnswerAction: stand("answer"),
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => void (world.refreshed += 1) }) }));

import type { ReactElement } from "react";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { PEOPLE_STEP, PeopleScreen } from "@/components/orbit/people/people-screen";
import { PersonScreen } from "@/components/orbit/people/person-screen";
import { drawRing } from "@/components/orbit/people/ring-canvas";
import { FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { fixturePeopleFacts, fixturePersonFacts } from "@/lib/orbit/fixtures/people";
import { buildPeople, buildPerson, type PeoplePage, type PeopleRow, type PersonFacts, type PersonPage } from "@/lib/orbit/people/model";
import { RING_CAPTION } from "@/lib/orbit/ring";

const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
const MAYA = person("maya").id;

const listPage = (): PeoplePage => buildPeople(fixturePeopleFacts({ community: null }));
const personFacts = (key: string, over: Partial<PersonFacts> = {}, papers: number | null = null): PersonFacts => ({ ...fixturePersonFacts(person(key).id, { community: null, calendar: "ucsf", papers })!, ...over });
const personPage = (key: string, over: Partial<PersonFacts> = {}, papers: number | null = null): PersonPage => buildPerson(personFacts(key, over, papers));

const wrap = (child: ReactElement) => (
  <OrbitSurfaceProvider fontVariables="font-a">
    <OrbitToastProvider>{child}</OrbitToastProvider>
  </OrbitSurfaceProvider>
);
const html = (child: ReactElement) => renderToString(wrap(child)).replace(/<!-- -->/g, "");
const words = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, " ");

async function mount(child: ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  await act(async () => root.render(wrap(child)));
  return { host, again: (next: ReactElement) => act(async () => root.render(wrap(next))) };
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const named = (root: ParentNode, name: string | RegExp) => Array.from(root.querySelectorAll<HTMLElement>("button, a, summary")).find((el) => (typeof name === "string" ? text(el) === name : name.test(text(el))));
const click = (el: HTMLElement | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const choose = (el: HTMLSelectElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
const toasts = () => Array.from(document.body.querySelectorAll('[role="status"]:not(p), [role="alert"]')).map((t) => t.textContent ?? "");
const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
const called = (name: string) => world.calls.filter(([n]) => n === name).map(([, input]) => input);
const bodyRows = (host: ParentNode) => Array.from(host.querySelectorAll<HTMLElement>("tbody tr"));

beforeEach(() => {
  world.calls = [];
  world.answers = {};
  world.refreshed = 0;
});

describe("People, as the server renders it", () => {
  it("lists every person with the five facts, and links each to their page", () => {
    const page = listPage();
    const markup = html(<PeopleScreen page={page} />);
    const said = words(markup);
    expect(said).toContain("Who needs what.");
    for (const heading of ["Person", "Works on", "Open for them", "Last funded year", "With this office"]) expect(said).toContain(heading);
    for (const row of page.rows) {
      expect(said).toContain(row.name);
      expect(markup).toContain(`href="${row.href}"`);
    }
    expect(said).toContain("No contact on record");
    expect(said).toContain("None in range does not mean nothing fits.");
  });

  it("never shows a score, and draws nothing that needs a canvas", () => {
    const markup = html(<PeopleScreen page={listPage()} />);
    expect(markup).not.toContain("<canvas");
    expect(words(markup)).not.toMatch(/\d+\s?%|\bscore\b/i);
  });

  it("says so when there is nobody to list", () => {
    const page = buildPeople({ ...fixturePeopleFacts({ community: null }), people: [] });
    const said = words(html(<PeopleScreen page={page} />));
    expect(said).toContain(page.empty!);
    expect(said).not.toContain("Works on");
  });
});

describe("People, in the browser", () => {
  const many = (n: number): PeoplePage => {
    const page = listPage();
    const base = page.rows[0]!;
    const rows: PeopleRow[] = Array.from({ length: n }, (_, i) => ({ ...base, id: `p-${i}`, name: `Invented Person ${String(i).padStart(3, "0")}`, href: `/orbit/people/p-${i}`, hay: `invented person ${String(i).padStart(3, "0")} ${i === n - 1 ? "zebrafish" : "islets"}` }));
    return { ...page, rows };
  };

  it("offers no search box for a short list", async () => {
    const { host } = await mount(<PeopleScreen page={listPage()} />);
    expect(host.querySelector("input")).toBeNull();
    expect(bodyRows(host)).toHaveLength(FIXTURE_PEOPLE.length);
  });

  it("shows a long list a screen at a time", async () => {
    const { host } = await mount(<PeopleScreen page={many(PEOPLE_STEP + 15)} />);
    expect(bodyRows(host)).toHaveLength(PEOPLE_STEP);
    await click(named(host, "Show 15 more"));
    expect(bodyRows(host)).toHaveLength(PEOPLE_STEP + 15);
    expect(named(host, /^Show \d+ more$/)).toBeUndefined();
  });

  it("narrows the list as a word is typed, across everyone and not only the rows on screen", async () => {
    const { host } = await mount(<PeopleScreen page={many(PEOPLE_STEP + 15)} />);
    await type(host.querySelector("input")!, "zebrafish");
    expect(bodyRows(host).map((r) => text(r.querySelector("a")))).toEqual([`Invented Person ${String(PEOPLE_STEP + 14).padStart(3, "0")}`]);
    expect(text(host.querySelector('p[role="status"]'))).toBe(`1 of ${PEOPLE_STEP + 15} people`);
    await type(host.querySelector("input")!, "nothing like this");
    expect(bodyRows(host)).toHaveLength(0);
    expect(text(host)).toContain("Nobody matches that.");
  });
});

describe("a person, as the server renders it", () => {
  it("says everything the ring shows in words, so the page reads the same with the canvas turned off", () => {
    const page = personPage("maya");
    const markup = html(<PersonScreen page={page} community={null} />);
    const said = words(markup);
    expect(said).toContain("Maya Chen, PhD");
    expect(said).toContain(RING_CAPTION);
    expect(said).toContain("from PubMed subject headings");
    for (const part of page.ring.lines) {
      expect(said).toContain(part.name);
      expect(said).toContain(part.line);
    }
    // The picture itself is one labelled image that points at the list.
    expect(markup).toMatch(/<canvas[^>]*role="img"/);
    expect(markup).toContain(`aria-label="${page.ring.label}"`);
    expect(markup).toMatch(/<canvas[^>]*aria-describedby="orbit-person-themes"/);
    expect(markup).toContain('id="orbit-person-themes"');
  });

  it("gives someone with few papers a plain sentence and no circle", () => {
    const page = personPage("maya", {}, 5);
    const markup = html(<PersonScreen page={page} community={null} />);
    expect(markup).not.toContain("<canvas");
    expect(markup).not.toContain("data-ring-mini");
    const said = words(markup);
    for (const w of page.ring.words) expect(said).toContain(w);
    expect(said).not.toContain(RING_CAPTION);
  });

  it("gives someone with no papers a sentence too", () => {
    const markup = html(<PersonScreen page={personPage("maya", {}, 0)} community={null} />);
    expect(markup).not.toContain("<canvas");
    expect(words(markup)).toContain("No verified papers are on file for Maya.");
  });

  it("shows what is open, the history, the awards and the notes", () => {
    const page = personPage("maya");
    const said = words(html(<PersonScreen page={page} community={null} />));
    expect(said).toContain("Open for Maya");
    for (const row of page.open.rows) {
      expect(said).toContain(row.title);
      expect(said).toContain(row.stateWord);
    }
    expect(said).toContain(`Ruled out · ${page.ruledOut.length}`);
    expect(said).toContain("History with this office");
    expect(said).toContain("Awards on record");
    expect(said).toContain("Prefers a short call to a long email. Mornings are best.");
    expect(said).toContain("Private note, for this office only. Maya never sees it.");
  });

  it("never shows a score or a percentage", () => {
    for (const key of ["maya", "eli", "sana", "omar", "ines", "theo"]) {
      const said = words(html(<PersonScreen page={personPage(key)} community={null} />));
      expect(said, key).not.toMatch(/\d\s?%|\bscore\b|\bprobab/i);
    }
  });

  it("offers one button in a row, and only where the next move is a message", () => {
    const page = personPage("maya");
    const markup = html(<PersonScreen page={page} community={null} />);
    const offered = page.open.rows.filter((r) => r.write).length;
    expect(offered).toBeGreaterThan(0);
    expect((markup.match(/(Write to|Nudge|Reply to) Maya/g) ?? []).length).toBe(offered);
  });

  it("says notes are not set up when the table is not there, and offers no general note", () => {
    const page = personPage("eli", { notes: null });
    const said = words(html(<PersonScreen page={page} community={null} />));
    expect(said).toContain("Notes about a person are not set up yet.");
    expect(said).not.toContain("Add note");
  });

  it("says so for someone marked do not contact, and offers no message", () => {
    const base = personFacts("maya");
    const page = buildPerson({ ...base, person: { ...base.person, doNotContact: true } });
    const said = words(html(<PersonScreen page={page} community={null} />));
    expect(said).toContain("Marked do not contact on the profile.");
    expect(said).not.toMatch(/(Write to|Nudge|Reply to) Maya/);
  });

  it("keeps the chosen community in the way back", () => {
    const markup = html(<PersonScreen page={personPage("maya")} community="immunox" />);
    expect(markup).toContain('href="/orbit/people?community=immunox"');
  });
});

describe("the ring's picture", () => {
  it("draws nothing, and breaks nothing, where a canvas cannot be drawn on", () => {
    const page = personPage("maya");
    const canvas = document.createElement("canvas");
    Object.defineProperty(canvas, "clientWidth", { value: 400 });
    Object.defineProperty(canvas, "clientHeight", { value: 400 });
    canvas.getContext = (() => null) as typeof canvas.getContext;
    expect(drawRing(canvas, page.ring.ring)).toBe(false);
    canvas.getContext = (() => {
      throw new Error("not implemented");
    }) as typeof canvas.getContext;
    expect(drawRing(canvas, page.ring.ring)).toBe(false);
  });

  it("draws one stroke for each paper, the same strokes every time", () => {
    const page = personPage("maya");
    const draw = () => {
      const strokes: string[] = [];
      let last: string | null = null;
      const c = {
        setTransform: () => undefined,
        clearRect: () => undefined,
        setLineDash: () => undefined,
        beginPath: () => void (last = null),
        arc: (x: number, y: number, r: number, a: number, b: number) => void (last = `${r.toFixed(3)}:${a.toFixed(4)}:${b.toFixed(4)}`),
        moveTo: () => undefined,
        lineTo: () => undefined,
        stroke() {
          if (last && (this as { lineWidth: number }).lineWidth >= 1.5) strokes.push(last);
        },
        fillRect: () => undefined,
        fillText: () => undefined,
        lineWidth: 1,
        strokeStyle: "",
        fillStyle: "",
        font: "",
        textAlign: "",
        lineCap: "",
      };
      const canvas = document.createElement("canvas");
      Object.defineProperty(canvas, "clientWidth", { value: 400 });
      Object.defineProperty(canvas, "clientHeight", { value: 400 });
      canvas.getContext = (() => c) as unknown as typeof canvas.getContext;
      expect(drawRing(canvas, page.ring.ring)).toBe(true);
      return strokes;
    };
    const first = draw();
    expect(first).toHaveLength(page.ring.ring.dashes.length);
    expect(draw()).toEqual(first);
  });

  it("mounts with a canvas that cannot be drawn on, and the page is all there", async () => {
    // jsdom has no canvas: `getContext` answers nothing. The page must not depend on it.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const page = personPage("maya");
    const { host } = await mount(<PersonScreen page={page} community={null} />);
    const canvas = host.querySelector("canvas")!;
    expect(canvas.getAttribute("role")).toBe("img");
    expect("drawn" in canvas.dataset).toBe(false);
    expect(text(host)).toContain(page.ring.lines[0]!.line);
    expect(text(host)).toContain("Open for Maya");
  });
});

describe("a person's notes", () => {
  const field = (host: ParentNode) => host.querySelector<HTMLTextAreaElement>("textarea")!;

  it("saves a note about the person, says who can read it, and offers Undo", async () => {
    world.answers.add = { ok: true, noteId: "note-9" };
    const { host } = await mount(<PersonScreen page={personPage("maya")} community={null} />);
    expect(named(host, "Add note")!.hasAttribute("disabled")).toBe(true);
    await type(field(host), "  Asked to be reminded in January.  ");
    await click(named(host, "Add note"));
    expect(called("add")).toEqual([{ investigatorId: MAYA, body: "Asked to be reminded in January." }]);
    expect(toasts().join(" ")).toContain("Note added. Only this office can read it.");
    expect(field(host).value).toBe("");
    expect(world.refreshed).toBe(1);
    await click(named(document.body, "Undo"));
    expect(called("remove")).toEqual([{ noteId: "note-9" }]);
  });

  it("keeps what was typed when the note is refused, and says why", async () => {
    world.answers.add = { ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." };
    const { host } = await mount(<PersonScreen page={personPage("maya")} community={null} />);
    await type(field(host), "A note.");
    await click(named(host, "Add note"));
    expect(toasts().join(" ")).toContain("Fixtures mode. Nothing was saved or sent.");
    expect(field(host).value).toBe("A note.");
    expect(world.refreshed).toBe(0);
  });

  it("lets the author remove their own note, with a way back, and nobody else's", async () => {
    const base = personFacts("maya");
    const page = buildPerson({ ...base, notes: [...base.notes!, { id: "note-colleague", body: "A colleague's note.", authorId: "someone-else", authorName: "Fixtures colleague", createdAt: "2026-12-15T18:00:00Z" }] });
    const { host } = await mount(<PersonScreen page={page} community={null} />);
    const removes = Array.from(host.querySelectorAll("button")).filter((b) => /^Remove/.test(text(b)));
    expect(removes).toHaveLength(1);
    await click(removes[0]);
    expect(called("remove")).toEqual([{ noteId: base.notes![0]!.id }]);
    await click(named(document.body, "Undo"));
    expect(called("restore")).toEqual([{ noteId: base.notes![0]!.id }]);
  });

  it("logs a call about one notice through Outreach, against the person's place on it", async () => {
    const page = personPage("maya");
    const row = page.open.rows.find((r) => r.recipientId)!;
    const { host } = await mount(<PersonScreen page={page} community={null} />);
    await type(field(host), "Spoke on Tuesday.");
    await choose(host.querySelector("select")!, row.recipientId!);
    expect(named(host, "Log the call")).toBeDefined();
    await click(named(host, "Log the call"));
    expect(called("call")).toEqual([{ investigatorId: MAYA, recipientId: row.recipientId, note: "Spoke on Tuesday." }]);
    expect(called("add")).toEqual([]);
    expect(toasts().join(" ")).toContain("Call logged. It is kept with the notice in Outreach.");
  });

  it("still logs a call where notes are not set up", async () => {
    const page = personPage("maya", { notes: null });
    const { host } = await mount(<PersonScreen page={page} community={null} />);
    expect(named(host, "Add note")).toBeUndefined();
    await type(field(host), "Spoke on Tuesday.");
    await click(named(host, "Log the call"));
    expect(called("call")).toHaveLength(1);
  });

  it("offers no form where there is nowhere to keep a note", async () => {
    const base = personFacts("eli");
    const page = buildPerson({ ...base, notes: null, pairs: base.pairs.map((p) => ({ ...p, recipient: null, recipientId: null })) });
    const { host } = await mount(<PersonScreen page={page} community={null} />);
    expect(host.querySelector("textarea")).toBeNull();
  });
});

describe("writing from a person's page", () => {
  it("opens the composer for that person and that notice, and sends nothing by itself", async () => {
    const page = personPage("maya");
    const row = page.open.rows.find((r) => r.write)!;
    const { host } = await mount(<PersonScreen page={page} community={null} />);
    expect(dialog()).toBeNull();
    const label = row.write!.mode === "nudge" ? "Nudge Maya" : `${row.write!.label} to Maya`;
    await click(named(host, new RegExp(`^${label}`)));
    expect(called("open")).toEqual([{ opportunityId: row.opportunityId, people: [MAYA] }]);
    expect(dialog()).not.toBeNull();
    expect(text(dialog())).toContain(row.title);
    expect(called("send")).toEqual([]);
    expect(called("reply")).toEqual([]);
  });
});
