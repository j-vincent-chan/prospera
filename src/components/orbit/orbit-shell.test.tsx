/**
 * @vitest-environment jsdom
 *
 * Orbit's frame as the server renders it, and its two portalled pieces: the
 * panel and the toast, which render into `document.body` and so have to carry
 * Orbit's scope themselves.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { OrbitPanel } from "@/components/orbit/orbit-panel";
import { OrbitSearchButton } from "@/components/orbit/orbit-search-button";
import { OrbitShell } from "@/components/orbit/orbit-shell";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider, useOrbitToast } from "@/components/orbit/orbit-toast";
import type { OrbitContext } from "@/lib/orbit/context";

const nav = vi.hoisted(() => ({ pathname: "/orbit", search: "", pushed: [] as string[] }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: (to: string) => nav.pushed.push(to), refresh: vi.fn() }),
}));

const FONTS = "font-a font-b font-c";
const context = (over: Partial<OrbitContext> = {}): OrbitContext => ({
  fixtures: false,
  team: { id: "t", name: "Fixtures team", archived: false },
  viewer: { id: "u", isAdmin: false },
  calendar: "ucsf", routing: null,
  communities: [
    { id: "c1", slug: "immunox", label: "ImmunoX" },
    { id: "c2", slug: "diabetes-center", label: "Diabetes Center" },
  ],
  today: "2026-12-21",
  classicAvailable: true,
  isDefault: false,
  ...over,
});
const shell = (over: Partial<OrbitContext> = {}, at = "/orbit", search = "") => {
  nav.pathname = at;
  nav.search = search;
  return renderToString(
    <OrbitShell context={context(over)} fontVariables={FONTS}>
      <p>the page</p>
    </OrbitShell>,
  );
};
/** The text of a rendered element, without React's comment markers. */
const text = (html: string) => html.replace(/<!-- -->/g, "");

describe("Orbit's frame", () => {
  it("is scoped: one wrapper carries the attribute and the fonts", () => {
    const html = shell();
    expect(html.startsWith('<div data-interface="orbit" class="font-a font-b font-c ')).toBe(true);
    expect(html.split('data-interface="orbit"').length - 1).toBe(1);
    expect(html).toContain("the page");
  });

  it("has the five sections in order, twice: the header and the phone bar", () => {
    const html = shell();
    for (const label of ["Primary", "Primary, phone"]) {
      const start = html.indexOf(`aria-label="${label}"`);
      const block = html.slice(start, html.indexOf("</nav>", start));
      const at = ["Today", "Opportunities", "People", "Pipeline", "Landscape"].map((n) => block.indexOf(`>${n}<`));
      expect(at.every((i) => i > -1), label).toBe(true);
      expect([...at].sort((a, b) => a - b), label).toEqual(at);
    }
  });

  it("marks the section the address is in, and only that one", () => {
    const html = shell({}, "/orbit/pipeline");
    expect(html.split('aria-current="page"').length - 1).toBe(2);
    expect(html).toMatch(/aria-current="page"[^>]*href="\/orbit\/pipeline"|href="\/orbit\/pipeline"[^>]*aria-current="page"/);
  });

  it("offers the communities, with all communities first, and carries the choice on every section link", () => {
    const html = shell({}, "/orbit/people", "community=immunox");
    const select = html.slice(html.indexOf("<select"), html.indexOf("</select>"));
    expect(select).toContain('aria-label="Community"');
    expect(Array.from(select.matchAll(/<option[^>]*>([^<]*)</g)).map((m) => m[1])).toEqual(["All communities", "ImmunoX", "Diabetes Center"]);
    expect(select).toMatch(/<option[^>]*value="immunox"[^>]*selected/);
    expect(html).toContain('href="/orbit/pipeline?community=immunox"');
    expect(html).toContain('href="/orbit?community=immunox"');
  });

  it("opens with the logo: the wordmark, the symbol alone on a very narrow screen, and the name once for a screen reader", () => {
    const html = text(shell());
    const home = html.match(/<a[^>]*href="\/orbit"[^>]*>(.*?)<\/a>/)![1];
    expect(home.match(/<svg/g)).toHaveLength(2);
    expect(home.match(/aria-hidden="true"/g)).toHaveLength(2);
    expect(home).toContain("max-[379px]:hidden");
    expect(home).toContain("min-[380px]:hidden");
    // The ring's first arc, in Orbit's first theme color, starting at the stem.
    expect(home).toContain('stroke="#61edc5"');
    expect(home.match(/Prospera/g)).toHaveLength(1);
    expect(home).toContain('<span class="sr-only">Prospera</span>');
  });

  it("leads back to classic Prospera, and says what this is", () => {
    const html = text(shell());
    expect(html).toContain(">Back to classic Prospera<");
    expect(html).toMatch(/href="\/review"[^>]*>Back to classic Prospera</);
    expect(html).toContain("Orbit preview");
    expect(html).not.toContain("Fixtures mode");
    expect(html).not.toContain("invented");
  });

  it("says so, on every screen, in fixtures mode", () => {
    const html = text(shell({ fixtures: true }));
    expect(html).toContain("Fixtures mode");
    expect(html).toContain("Every person, opportunity and date here is invented, and nothing is saved or sent.");
  });

  it("is not a preview once Orbit is the team's default", () => {
    const html = text(shell({ isDefault: true }));
    expect(html).not.toContain("Orbit preview");
    expect(html).not.toContain("Back to classic Prospera");
    expect(html).not.toContain('role="note"');
    // The classic screens stay one press away, with the marker that keeps old addresses on classic.
    expect(html).toMatch(/href="\/review\?classic=stay"[^>]*>Use the classic screens</);
    // "More" is in the header, closed until pressed.
    expect(html).toMatch(/aria-expanded="false"[^>]*>[\s\S]*More</);
  });

  it("still says so when the default team is archived", () => {
    const html = text(shell({ isDefault: true, team: { id: "t", name: "Fixtures team", archived: true } }));
    expect(html).toContain('role="note"');
    expect(html).toContain("Fixtures team is archived, so the workspace is read-only.");
  });

  it("gives a preview team no More menu, and the plain way back", () => {
    const html = text(shell());
    expect(html).not.toContain("aria-expanded");
    expect(html).toMatch(/href="\/review"[^>]*>Back to classic Prospera</);
  });

  it("offers no link to classic screens when none can work", () => {
    const html = text(shell({ fixtures: true, classicAvailable: false }));
    expect(html).not.toContain('href="/review"');
    expect(html).toContain("Classic Prospera needs a database");
  });

  it("says when the team is archived", () => {
    expect(text(shell({ team: { id: "t", name: "Fixtures team", archived: true } }))).toContain("Fixtures team is archived, so the workspace is read-only.");
  });

  it("has a search button and a way past the header for a keyboard", () => {
    const html = text(shell());
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('href="#orbit-main"');
    expect(html).toContain('id="orbit-main"');
  });
});

/** Mounts `ui` in a real DOM for one test. */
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

describe("the header's search", () => {
  const field = () => document.body.querySelector('[role="dialog"] input') as HTMLInputElement | null;
  const open = async () => {
    nav.pushed.length = 0;
    const host = await mount(
      <OrbitSurfaceProvider fontVariables={FONTS}>
        <OrbitSearchButton />
      </OrbitSurfaceProvider>,
    );
    await act(async () => host.querySelector("button")?.click());
    return host;
  };
  const type = (value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), value);
      field()!.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const submit = () => act(async () => void document.body.querySelector('[role="dialog"] form')!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

  it("opens a panel with one field, and says what it does not search yet", async () => {
    await open();
    expect(field()?.getAttribute("aria-label")).toBe("Search opportunities");
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("People and pursuits are not searched from here yet.");
  });

  it("runs the search on Opportunities, in All, keeping the chosen community", async () => {
    window.history.replaceState(null, "", "/orbit/people?community=immunox");
    onTestFinished(() => window.history.replaceState(null, "", "/"));
    await open();
    await type("  early-career   over $150k ");
    await submit();
    expect(nav.pushed).toEqual(["/orbit/opportunities?q=early-career+over+%24150k&view=all&community=immunox"]);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it("does nothing for an empty search", async () => {
    await open();
    await type("   ");
    await submit();
    expect(nav.pushed).toEqual([]);
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
  });
});

describe("Orbit's panel", () => {
  it("renders into the body, outside the wrapper, carrying Orbit's attribute and fonts", async () => {
    const host = await mount(
      <OrbitSurfaceProvider fontVariables={FONTS}>
        <OrbitPanel open onClose={() => undefined} label="Evidence">
          <button type="button">Inside</button>
        </OrbitPanel>
      </OrbitSurfaceProvider>,
    );
    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute("aria-label")).toBe("Evidence");
    expect(host.contains(dialog)).toBe(false);
    const surface = dialog?.closest('[data-interface="orbit"]');
    expect(surface).not.toBeNull();
    for (const name of FONTS.split(" ")) expect(surface?.classList.contains(name)).toBe(true);
  });

  it("closes on Escape and on the backdrop, and is absent when closed", async () => {
    const onClose = vi.fn();
    await mount(
      <OrbitSurfaceProvider fontVariables={FONTS}>
        <OrbitPanel open onClose={onClose} label="Evidence">
          <button type="button">Inside</button>
        </OrbitPanel>
        <OrbitPanel open={false} onClose={() => undefined} label="Closed">
          <p>never shown</p>
        </OrbitPanel>
      </OrbitSurfaceProvider>,
    );
    expect(document.body.querySelectorAll('[role="dialog"]').length).toBe(1);
    await act(async () => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => (document.body.querySelector('[data-interface="orbit"] > [aria-hidden]') as HTMLElement).click());
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("refuses to render outside the Orbit layout, where it would come out unstyled", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => renderToString(<OrbitPanel open onClose={() => undefined} label="x">x</OrbitPanel>)).toThrow(/inside the Orbit layout/);
    quiet.mockRestore();
  });
});

describe("Orbit's toast", () => {
  function Raise({ spec }: { spec: Parameters<ReturnType<typeof useOrbitToast>>[0] }) {
    const toast = useOrbitToast();
    return (
      <button type="button" onClick={() => toast(spec)}>
        raise
      </button>
    );
  }
  const raise = async (spec: Parameters<ReturnType<typeof useOrbitToast>>[0]) => {
    const host = await mount(
      <OrbitSurfaceProvider fontVariables={FONTS}>
        <OrbitToastProvider>
          <Raise spec={spec} />
        </OrbitToastProvider>
      </OrbitSurfaceProvider>,
    );
    await act(async () => host.querySelector("button")?.click());
    return host;
  };

  it("renders into the body carrying Orbit's attribute and fonts, and is announced politely", async () => {
    const host = await raise({ message: "Shortlisted." });
    const toast = document.body.querySelector('[role="status"]');
    expect(toast?.textContent).toContain("Shortlisted.");
    expect(host.contains(toast)).toBe(false);
    const surface = toast?.closest('[data-interface="orbit"]');
    expect(surface).not.toBeNull();
    for (const name of FONTS.split(" ")) expect(surface?.classList.contains(name)).toBe(true);
  });

  it("runs the way back once and goes away", async () => {
    const undo = vi.fn();
    await raise({ message: "Set aside.", action: { label: "Undo", onClick: undo } });
    const button = Array.from(document.body.querySelectorAll('[role="status"] button')).find((b) => b.textContent === "Undo") as HTMLButtonElement;
    await act(async () => button.click());
    expect(undo).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[role="status"]')).toBeNull();
  });

  it("announces a failure at once, with a mark as well as a color", async () => {
    await raise({ message: "Fixtures mode. Nothing was saved or sent.", tone: "error" });
    const alert = document.body.querySelector('[role="alert"]');
    expect(alert?.getAttribute("aria-live")).toBe("assertive");
    expect(alert?.textContent).toContain("!");
    expect(alert?.textContent).toContain("Nothing was saved or sent.");
  });
});

describe("a person with communities of their own", () => {
  it("is offered only theirs, with all of theirs together as the first choice", () => {
    const html = text(shell({ ownCommunities: true }));
    expect(html).toContain('<option value="" selected="">All my communities</option>');
    expect(html).not.toContain(">All communities<");
  });

  it("has nothing to choose between when they serve one community", () => {
    const html = text(shell({ ownCommunities: true, communities: [{ id: "c2", slug: "diabetes-center", label: "Diabetes Center" }] }));
    expect(html).not.toContain("All my communities");
    expect(html).toContain('<option value="diabetes-center" selected="">Diabetes Center</option>');
  });

  it("links the page where the lists are chosen for an owner or admin only", () => {
    expect(shell({ viewer: { id: "u", isAdmin: true } })).toContain('href="/orbit/team/communities"');
    expect(shell()).not.toContain('href="/orbit/team/communities"');
  });
});
