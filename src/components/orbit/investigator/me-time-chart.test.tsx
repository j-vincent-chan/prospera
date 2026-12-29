/**
 * @vitest-environment jsdom
 *
 * The chart of time and money as it is used: choosing a bar, the two
 * windows, the filter, and everything in words. Everyone here is invented.
 */
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { MeTimeChart } from "@/components/orbit/investigator/me-time-chart";
import { fixtureGrants, fixtureInvestigatorFacts } from "@/lib/orbit/fixtures/investigator";
import { buildMeFunding, buildMeTime } from "@/lib/orbit/investigator/time";
import { buildMeToday } from "@/lib/orbit/investigator/today";
import type { InvestigatorFacts } from "@/lib/orbit/investigator/model";

const facts = fixtureInvestigatorFacts({ answered: "interested" });
const timeOf = (f: InvestigatorFacts) => buildMeTime(f, buildMeToday(f, "ucsf"), "ucsf");
const funding = async (look?: string) => buildMeFunding(await fixtureGrants(look), facts.today, "ucsf");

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
  await act(async () => root.render(child));
  return host;
}
const press = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click());
const button = (host: Element, starts: string) => Array.from(host.querySelectorAll("button")).find((b) => b.textContent!.trim().startsWith(starts));
const bars = (host: Element) => Array.from(host.querySelectorAll("[data-time-item]")).map((b) => b.getAttribute("data-time-item"));

describe("the chart", () => {
  it("opens on the one to start first, and choosing another shows its day", async () => {
    const host = await mount(<MeTimeChart time={timeOf(facts)} funding={await funding()} />);
    const chosen = () => host.querySelector("[data-time-chosen]")!;
    expect(chosen().textContent).toContain("Start by December 30");
    expect(chosen().querySelector("a")!.getAttribute("href")).toMatch(/^\/orbit\/me\/opportunities\//);
    await press(host.querySelector('[data-time-item="renewal"]'));
    expect(chosen().textContent).toContain("Next renewal date for your R01");
    expect(chosen().textContent).toContain("Start by January 21");
    expect(chosen().querySelector("a")).toBeNull();
    expect(host.querySelectorAll('[data-time-item][aria-pressed="true"]')).toHaveLength(1);
  });

  it("shows one lane when asked, and a longer window", async () => {
    const host = await mount(<MeTimeChart time={timeOf(facts)} funding={await funding()} />);
    const all = bars(host);
    await press(button(host, "Your funding"));
    expect(host.querySelectorAll("[data-lane]")).toHaveLength(1);
    expect(bars(host)).toHaveLength(3);
    await press(button(host, "Your funding"));
    expect(bars(host)).toEqual(all);
    await press(button(host, "12 months"));
    expect(host.textContent).toContain("Jan 2027");
  });

  it("has every date in words whatever is chosen, with what has no date", async () => {
    const f = structuredClone(facts);
    f.cards.push({ ...structuredClone(f.cards[0]!), opportunityId: "undated", invitation: null, notice: { ...f.cards[0]!.notice, id: "undated", title: "An invented call with no date", due: null, loi: null, dueNote: "No date announced" } });
    const time = timeOf(f);
    const money = await funding();
    const host = await mount(<MeTimeChart time={time} funding={money} />);
    await press(button(host, "Found for you"));
    const list = host.querySelector("details")!.textContent!;
    for (const i of [...time.items, ...money.items]) {
      expect(list).toContain(i.title);
      expect(list).toContain(i.said);
      expect(list).toContain(i.kind === "grant" || i.kind === "shared" ? i.head : i.sub.replace(" · ", ", "));
    }
    expect(list).toContain("An invented call with no date");
    expect(host.textContent).toContain("1 opportunity has no date to draw.");
  });

  it("shows the opportunities while the grants are still being read, and says so", async () => {
    const host = await mount(<MeTimeChart time={timeOf(facts)} funding={null} />);
    expect(bars(host).length).toBeGreaterThan(0);
    expect(host.querySelector('[data-lane="funding"]')!.textContent).toContain("Reading your grants…");
  });

  it("still shows the opportunities to someone whose grants are not held, with a plain line about them", async () => {
    const with_ = await mount(<MeTimeChart time={timeOf(facts)} funding={await funding("none")} />);
    expect(bars(with_)).toEqual(timeOf(facts).items.map((i) => i.id));
    expect(with_.querySelector('[data-lane="funding"]')!.textContent).toContain("Prospera does not hold your grants yet");
    expect(with_.querySelector('[data-time-list="funding"]')!.textContent).toContain("Prospera does not hold your grants yet");
  });
});
