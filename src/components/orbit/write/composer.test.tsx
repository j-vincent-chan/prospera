/**
 * @vitest-environment jsdom
 *
 * The composer panel: the whole message is on screen before anything can be
 * sent, Send is two steps, and a refusal keeps what was written. The actions
 * are stood in for, so nothing here can send. Everyone is invented.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const world = vi.hoisted(() => ({
  calls: [] as Array<[string, unknown]>,
  answers: {} as Record<string, unknown>,
  change: ((f: unknown) => f) as (f: never) => unknown,
  refreshed: 0,
}));

vi.mock("@/app/actions/orbit-write-actions", async () => {
  const { fixtureWriteFacts } = await import("@/lib/orbit/fixtures/write");
  const { buildComposer } = await import("@/lib/orbit/write/model");
  const stand = (name: string) => async (input: unknown) => (world.calls.push([name, input]), world.answers[name] ?? { ok: true, sent: 1, failed: [] });
  return {
    openComposerAction: async (input: { opportunityId: string; people: string[] }) => {
      world.calls.push(["open", input]);
      if (world.answers.open) return world.answers.open;
      const facts = fixtureWriteFacts(input.opportunityId, input.people);
      return facts ? { ok: true, composer: buildComposer(world.change(facts as never) as never) } : { ok: false, error: "That opportunity could not be opened." };
    },
    sendMessageAction: stand("send"),
    sendFollowUpAction: stand("reply"),
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => void (world.refreshed += 1) }) }));

import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { WriteComposer } from "@/components/orbit/write/composer";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import type { WriteFacts } from "@/lib/orbit/write/model";
import { DEFAULT_PERSONAL_LINE } from "@/lib/outreach/draft";

const notice = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!.id;

let closed = 0;
async function open(key: string, people: string[]) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  await act(async () =>
    root.render(
      <OrbitSurfaceProvider fontVariables="font-a">
        <OrbitToastProvider>
          <WriteComposer request={{ opportunityId: notice(key), people: people.map(person) }} onClose={() => void (closed += 1)} />
        </OrbitToastProvider>
      </OrbitSurfaceProvider>,
    ),
  );
  // The composer is read after the panel opens.
  await act(async () => {});
  return document.body.querySelector<HTMLElement>('[role="dialog"]')!;
}

const named = (root: ParentNode, name: string | RegExp) => Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((el) => (typeof name === "string" ? el.textContent?.replace(/\s+/g, " ").trim() === name : name.test(el.textContent ?? "")));
const click = (el: HTMLElement | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
const labelled = (root: ParentNode, label: string) => {
  const l = Array.from(root.querySelectorAll("label")).find((x) => x.textContent?.replace(/\s+/g, " ").trim().startsWith(label))!;
  return document.getElementById(l.getAttribute("for")!) as HTMLInputElement | HTMLTextAreaElement;
};
const setValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const previews = (panel: HTMLElement) => Array.from(panel.querySelectorAll("iframe")).map((f) => f.getAttribute("srcdoc") ?? "");
const sent = () => world.calls.filter(([name]) => name !== "open");
const alerts = () => Array.from(document.body.querySelectorAll('[role="alert"], [role="status"]')).map((t) => t.textContent ?? "");

beforeEach(() => {
  world.calls = [];
  world.answers = {};
  world.change = (f) => f;
  world.refreshed = 0;
  closed = 0;
});

describe("a first message to several people", () => {
  it("puts every person's whole message on screen, and what to check before sending", async () => {
    const panel = await open("repair", ["maya", "eli", "theo"]);
    expect(panel.getAttribute("aria-label")).toBe("Write to 2 people");
    expect(panel.textContent).toContain("Before you send · for you only");
    expect(panel.textContent).toContain("Each person gets their own message. Nobody is told who else was asked.");
    expect(panel.textContent).toContain("Eli Navarro. No email address is on file for Eli.");
    const shown = previews(panel);
    expect(shown).toHaveLength(2);
    expect(shown[0]).toContain("Dear Dr. Chen,");
    expect(shown[0]).toContain("Immune signals that protect beta cells from stress");
    expect(shown[1]).toContain("Dear Dr. Shah,");
    expect(shown[0]).not.toContain("Shah");
    expect(Array.from(panel.querySelectorAll("iframe")).map((f) => f.getAttribute("title"))).toEqual(["The message as Maya Chen will receive it", "The message as Theo Shah will receive it"]);
    expect(panel.textContent).toContain("has to be recorded here by hand");
  });
  it("sends nothing by opening", async () => {
    await open("repair", ["maya", "theo"]);
    expect(world.calls).toEqual([["open", { opportunityId: notice("repair"), people: [person("maya"), person("theo")] }]]);
  });
  it("asks once more, with the number of emails, before it sends", async () => {
    const panel = await open("repair", ["maya", "theo"]);
    await click(named(panel, "Send 2 messages"));
    expect(panel.textContent).toContain("This sends 2 emails now, to Maya Chen and Theo Shah. They cannot be recalled.");
    expect(sent()).toEqual([]);
    await click(named(panel, "Not yet"));
    expect(named(panel, "Send now")).toBeUndefined();
    expect(sent()).toEqual([]);
    await click(named(panel, "Send 2 messages"));
    await click(named(panel, "Send now"));
    expect(sent()).toHaveLength(1);
    expect(sent()[0]![0]).toBe("send");
    expect(sent()[0]![1]).toMatchObject({ opportunityId: notice("repair"), mode: "first", lookAgain: null, people: [{ investigatorId: person("maya"), why: expect.stringContaining("Immune signals") }, { investigatorId: person("theo"), why: expect.stringContaining("Beta cell stress") }] });
    expect(closed).toBe(1);
    expect(world.refreshed).toBe(1);
    expect(alerts().join(" ")).toContain("1 message sent.");
  });
  it("sends the words as they were edited, and shows them in the message as they are typed", async () => {
    const panel = await open("repair", ["maya"]);
    await setValue(labelled(panel, "Subject"), "A subject of my own");
    await setValue(labelled(panel, "Why Maya"), "We spoke about this in October.");
    await setValue(labelled(panel, "What to know before deciding"), "");
    expect(previews(panel)[0]).toContain("We spoke about this in October.");
    expect(previews(panel)[0]).not.toContain("Worth knowing before you decide");
    await click(named(panel, "Send to Maya"));
    await click(named(panel, "Send now"));
    expect(sent()[0]![1]).toMatchObject({ subject: "A subject of my own", know: "", people: [{ investigatorId: person("maya"), why: "We spoke about this in October." }] });
  });
  it("goes back to the first step when the words change after Send was pressed", async () => {
    const panel = await open("repair", ["maya"]);
    await click(named(panel, "Send to Maya"));
    await setValue(labelled(panel, "The next step"), "Write back and we will find a time.");
    expect(named(panel, "Send now")).toBeUndefined();
    expect(named(panel, "Send to Maya")).toBeDefined();
  });
});

describe("a line with nothing cited behind it", () => {
  const bare = (f: WriteFacts): WriteFacts => ({ ...f, page: { ...f.page, people: f.page.people.map((p) => ({ ...p, lead: null })) } });

  it("is left empty, and nothing can be sent until the strategist writes it", async () => {
    world.change = bare as never;
    const panel = await open("repair", ["maya"]);
    expect(labelled(panel, "Why Maya").value).toBe("");
    expect(panel.textContent).toContain("Still to write.");
    expect(panel.textContent).toContain("Nothing is cited for this pair, so this line is yours to write.");
    expect(panel.textContent).toContain("Write the line about why for Maya first.");
    expect(named(panel, "Send to Maya")!.disabled).toBe(true);
    expect(panel.innerHTML).not.toContain(DEFAULT_PERSONAL_LINE);
    await setValue(labelled(panel, "Why Maya"), "Your lab came up when I read this notice.");
    expect(named(panel, "Send to Maya")!.disabled).toBe(false);
  });
});

describe("a nudge", () => {
  it("shows what was said, the follow-up line and the same email", async () => {
    const panel = await open("tolerance", ["maya"]);
    expect(panel.getAttribute("aria-label")).toBe("Nudge Maya Chen");
    expect(panel.textContent).toContain("Maya was asked on Dec 17 and has not answered.");
    expect(panel.textContent).toContain("Dec 17 · you sent");
    expect(previews(panel)[0]).toContain("Following up on my note from Dec 17");
    await click(named(panel, "Send to Maya"));
    await click(named(panel, "Send now"));
    expect(sent()[0]![1]).toMatchObject({ mode: "nudge", people: [{ investigatorId: person("maya") }] });
  });
});

describe("a reply", () => {
  it("is one plain text box that is the whole message, with no designed email", async () => {
    const panel = await open("early", ["sana"]);
    expect(panel.getAttribute("aria-label")).toBe("Reply to Sana Ellis");
    expect(panel.textContent).toContain("Sana stands at Interested, answered Dec 19. Sending does not change that.");
    expect(panel.textContent).toContain("Dec 19 · Sana replied interested");
    expect(previews(panel)).toEqual([]);
    expect(labelled(panel, "To Sana Ellis").value).toContain("Dear Dr. Ellis,");
    expect(panel.textContent).toContain("Everything in this box is sent, and nothing else.");
  });
  it("cannot be sent until something is written", async () => {
    const panel = await open("early", ["sana"]);
    expect(named(panel, "Send reply to Sana")!.disabled).toBe(true);
    expect(panel.textContent).toContain("Write your reply first.");
    await setValue(labelled(panel, "To Sana Ellis"), "Dear Dr. Ellis,\n\nJanuary works. I will send times.\n\nBest,\nAlex");
    expect(named(panel, "Send reply to Sana")!.disabled).toBe(false);
  });
  it("goes through the follow-up action, and says their answer stands", async () => {
    const panel = await open("early", ["sana"]);
    await setValue(labelled(panel, "To Sana Ellis"), "Dear Dr. Ellis,\n\nJanuary works.\n\nBest,\nAlex");
    await click(named(panel, "Send reply to Sana"));
    expect(panel.textContent).toContain("This sends 1 email now, to Sana Ellis. It cannot be recalled.");
    await click(named(panel, "Send now"));
    expect(sent()).toEqual([["reply", { opportunityId: notice("early"), investigatorId: person("sana"), subject: "Re: An R21 for new investigators in autoimmunity", body: "Dear Dr. Ellis,\n\nJanuary works.\n\nBest,\nAlex", lookAgain: null }]]);
    expect(alerts().join(" ")).toContain("1 message sent. Sana’s answer stands as it was.");
    expect(closed).toBe(1);
  });
});

describe("when to look again", () => {
  it("offers the team's usual wait, and sends a day only when the strategist chose one", async () => {
    const panel = await open("tolerance", ["maya"]);
    const date = labelled(panel, "Look again on") as HTMLInputElement;
    expect(date.value).toBe("2026-12-31");
    expect(date.min).toBe("2026-12-21");
    await setValue(date, "2027-01-08");
    await click(named(panel, "Send to Maya"));
    await click(named(panel, "Send now"));
    expect(sent()[0]![1]).toMatchObject({ lookAgain: "2027-01-08" });
  });
});

describe("when it does not go through", () => {
  it("shows the refusal as it came, and keeps the panel and the words", async () => {
    world.answers.send = { ok: false, error: "Nothing was sent, because something changed while this was open. Open it again to see where things stand." };
    const panel = await open("repair", ["maya"]);
    await setValue(labelled(panel, "Why Maya"), "A line I wrote.");
    await click(named(panel, "Send to Maya"));
    await click(named(panel, "Send now"));
    expect(panel.querySelector('[role="alert"]')!.textContent).toContain("Nothing was sent, because something changed");
    expect(labelled(panel, "Why Maya").value).toBe("A line I wrote.");
    expect(closed).toBe(0);
    expect(world.refreshed).toBe(0);
  });
  it("in fixtures mode says nothing was saved or sent, and does not mark it as a failure", async () => {
    world.answers.send = { ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." };
    const panel = await open("repair", ["maya"]);
    await click(named(panel, "Send to Maya"));
    await click(named(panel, "Send now"));
    const said = panel.querySelector('[role="alert"]')!;
    expect(said.textContent).toBe("Fixtures mode. Nothing was saved or sent.");
    expect(said.className).toContain("border-orbit-blue");
    expect(closed).toBe(0);
  });
  it("names anyone a message could not reach", async () => {
    world.answers.send = { ok: true, sent: 1, failed: [{ name: "Theo Shah", error: "The address was refused." }] };
    const panel = await open("repair", ["maya", "theo"]);
    await click(named(panel, "Send 2 messages"));
    await click(named(panel, "Send now"));
    expect(alerts().join(" ")).toContain("1 message sent. Not sent: Theo Shah (The address was refused.).");
  });
  it("says so when the message could not be prepared", async () => {
    world.answers.open = { ok: false, error: "That opportunity could not be opened." };
    const panel = await open("repair", ["maya"]);
    expect(panel.querySelector('[role="alert"]')!.textContent).toBe("That opportunity could not be opened.");
    expect(named(panel, /^Send/)).toBeUndefined();
  });
});

describe("nobody to write to", () => {
  it("gives the reason and no way to send", async () => {
    const panel = await open("therapy", ["ines"]);
    expect(panel.textContent).toContain("Cannot be written to from here");
    expect(panel.textContent).toContain("Inés has had 2 of 2 messages from the team this quarter");
    expect(named(panel, /^Send/)).toBeUndefined();
    expect(previews(panel)).toEqual([]);
    await click(named(panel, "Close"));
    expect(closed).toBe(1);
  });
});

describe("closing", () => {
  it("closes at once when nothing was written", async () => {
    const panel = await open("repair", ["maya"]);
    await click(named(panel, "Cancel"));
    expect(closed).toBe(1);
  });
  it("asks once before discarding words that were written", async () => {
    const panel = await open("repair", ["maya"]);
    await setValue(labelled(panel, "Why Maya"), "A line I wrote.");
    await click(named(panel, "Cancel"));
    expect(closed).toBe(0);
    expect(panel.textContent).toContain("Close without sending? What you wrote here is not kept.");
    await click(named(panel, "Keep writing"));
    expect(labelled(panel, "Why Maya").value).toBe("A line I wrote.");
    await click(named(panel, "Cancel"));
    await click(named(panel, "Close without sending"));
    expect(closed).toBe(1);
    expect(sent()).toEqual([]);
  });
});
