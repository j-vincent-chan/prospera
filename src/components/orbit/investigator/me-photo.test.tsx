/**
 * @vitest-environment jsdom
 *
 * The round picture beside a person's name on their own pages: their photo,
 * where pressing it changes it, and the drawing of their themes where they
 * have none. Everyone here is invented.
 */
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const world = vi.hoisted(() => ({ uploads: [] as Array<{ token: unknown; file: unknown }>, removals: [] as unknown[], answer: null as unknown }));
vi.mock("@/lib/orbit/record/load", () => ({ loadRecordFacts: async () => null }));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));
vi.mock("@/app/actions/orbit-investigator-actions", () => ({ addDirectionAction: async () => ({ ok: true }), clearLearnedAction: async () => ({ ok: true }), removeDirectionAction: async () => ({ ok: true }), shareDirectionAction: async () => ({ ok: true }), setBriefCadenceAction: async () => ({ ok: true }) }));
vi.mock("@/app/actions/orbit-own-photo-actions", () => ({
  uploadOwnPhotoAction: async (form: FormData) => (world.uploads.push({ token: form.get("token"), file: form.get("file") }), world.answer ?? { ok: true, url: "https://files.example/new.jpg?token=t" }),
  removeOwnPhotoAction: async (input: unknown) => (world.removals.push(input), { ok: true }),
}));
vi.mock("@/lib/orbit/connections/load", () => ({ loadOwnConnections: async () => null }));
vi.mock("@/lib/orbit/coauthors/load", () => ({ loadOwnCoAuthors: async () => undefined }));
vi.mock("@/lib/orbit/investigator/grant-themes-load", () => ({ loadOwnPaperGrants: async () => null }));
vi.mock("@/lib/orbit/investigator/evidence-load", () => ({ loadOwnEvidenceFor: async () => null }));
vi.mock("@/app/actions/orbit-own-connections-actions", () => ({ loadOwnPairEvidenceAction: async () => ({ ok: false, error: "not asked here" }) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, replace: () => {} }),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

import OwnPages from "@/app/(orbit-me)/orbit/me/[[...page]]/page";
import { MePhoto } from "@/components/orbit/investigator/me-photo";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { OWN_ACCOUNT, viewAsToken } from "@/lib/orbit/links/paths";

const open = (searchParams: Record<string, string> = {}, section = "overview") => OwnPages({ params: { page: [section] }, searchParams }) as Promise<ReactElement>;
beforeEach(() => {
  vi.stubEnv("ORBIT_FIXTURES", "1");
  vi.stubEnv("ORBIT_FIXTURES_INTERFACE", "orbit");
  world.uploads = [];
  world.removals = [];
  world.answer = null;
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
  });
  await act(async () =>
    root.render(
      <OrbitSurfaceProvider fontVariables="font-a">
        <OrbitToastProvider>{child}</OrbitToastProvider>
      </OrbitSurfaceProvider>,
    ),
  );
  return host;
}
const press = (el: Element) => act(async () => void el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
/** What choosing a file in the browser's own chooser does. */
const pick = (input: HTMLInputElement, file: File) =>
  act(async () => {
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
const jpeg = (bytes = 8) => new File([new Uint8Array(bytes)], "me.jpg", { type: "image/jpeg" });
const header = (host: HTMLElement) => host.querySelector<HTMLElement>("[data-header]")!;

describe("the picture beside the person's name", () => {
  it("is their photo on Overview, and a button that changes it", async () => {
    const host = await mount(await open());
    const box = header(host).querySelector("[data-photo]")!;
    expect(box.getAttribute("data-photo")).toBe("profiles");
    expect(box.querySelector("img")).not.toBeNull();
    expect(box.querySelector("button")!.getAttribute("aria-label")).toBe("Change your photo");
    // A UCSF Profiles photo can be covered, not taken away.
    expect(box.textContent).not.toContain("Remove photo");
  });

  it("is the drawing of their themes where they have no photo, and the button adds one", async () => {
    const host = await mount(await open({ photo: "0" }));
    const box = header(host).querySelector("[data-photo]")!;
    expect(box.getAttribute("data-photo")).toBe("ring");
    expect(box.querySelector("img")).toBeNull();
    // The same ringed drawing the office sees for them, at the size of the picture it stands in for.
    const glyph = box.querySelector<HTMLElement>("[data-glyph]")!;
    expect(glyph).not.toBeNull();
    expect([glyph.style.width, glyph.style.height]).toEqual(["72px", "72px"]);
    expect(box.querySelector("button")!.getAttribute("aria-label")).toBe("Add a photo of yourself");
  });

  it("sends the chosen file under the person's own pages, shows it at once and says the office sees it", async () => {
    const host = await mount(await open({ photo: "0" }));
    const file = jpeg();
    await pick(header(host).querySelector<HTMLInputElement>('input[type="file"]')!, file);
    expect(world.uploads).toEqual([{ token: OWN_ACCOUNT, file }]);
    const box = header(host).querySelector("[data-photo]")!;
    expect(box.getAttribute("data-photo")).toBe("upload");
    expect(box.querySelector("img")!.getAttribute("src")).toBe("https://files.example/new.jpg?token=t");
    expect(document.body.textContent).toContain("Your photo was saved. Your office sees it too.");
    expect(box.textContent).toContain("Remove photo");
  });

  it("turns away a file that is too large or not a picture before anything is sent", async () => {
    const host = await mount(await open());
    const input = header(host).querySelector<HTMLInputElement>('input[type="file"]')!;
    await pick(input, jpeg(5 * 1024 * 1024 + 1));
    expect(header(host).querySelector('[role="alert"]')!.textContent).toBe("A photo must be 5 MB or smaller.");
    await pick(input, new File(["%PDF"], "cv.pdf", { type: "application/pdf" }));
    expect(header(host).querySelector('[role="alert"]')!.textContent).toBe("Choose a JPEG, PNG or WebP picture.");
    expect(world.uploads).toEqual([]);
  });

  it("shows a refusal as it came, and the picture stays as it was", async () => {
    world.answer = { ok: false, error: "This link is not valid any more. Nothing was saved." };
    const host = await mount(await open());
    const before = header(host).querySelector("img")!.getAttribute("src");
    await pick(header(host).querySelector<HTMLInputElement>('input[type="file"]')!, jpeg());
    expect(document.body.textContent).toContain("This link is not valid any more. Nothing was saved.");
    expect(header(host).querySelector("img")!.getAttribute("src")).toBe(before);
  });

  it("an uploaded photo can be taken away, and the drawing stands in until the page is read again", async () => {
    const host = await mount(await open({ photo: "upload" }));
    const box = header(host).querySelector("[data-photo]")!;
    expect(box.getAttribute("data-photo")).toBe("upload");
    await press(Array.from(box.querySelectorAll("button")).find((b) => b.textContent === "Remove photo")!);
    expect(world.removals).toEqual([{ token: OWN_ACCOUNT }]);
    expect(header(host).querySelector("[data-photo]")!.getAttribute("data-photo")).toBe("ring");
    expect(header(host).textContent).not.toContain("Remove photo");
  });

  it("on the other sections it is the same picture, small, and not a button", async () => {
    const host = await mount(await open({}, "grants"));
    const box = host.querySelector('[data-header="compact"] [data-photo]')!;
    expect(box.getAttribute("data-photo")).toBe("photo");
    expect(box.querySelector("img")).not.toBeNull();
    expect(host.querySelector('[data-header="compact"] button')).toBeNull();
    expect(host.querySelector('[data-header="compact"] input')).toBeNull();
  });

  it("the drawing is there at once, and the photo is laid over it when it arrives", async () => {
    // UCSF Profiles' photo server can take over twenty seconds to answer: the circle is never empty meanwhile.
    const host = await mount(<MePhoto token={OWN_ACCOUNT} photo={{ url: "https://profiles.example/slow.jpg", source: "profiles" }} ring="conic-gradient(red, blue)" size={72} />);
    const glyph = host.querySelector<HTMLElement>("[data-glyph]")!;
    expect(glyph).not.toBeNull();
    expect([glyph.style.width, glyph.style.height]).toEqual(["72px", "72px"]);
    const img = host.querySelector("img")!;
    expect(img.className).toContain("absolute");
    // Arrived: the photo stands alone, so one with clear parts does not show the drawing through.
    await act(async () => void img.dispatchEvent(new Event("load")));
    expect(host.querySelector("img")).not.toBeNull();
    expect(host.querySelector("[data-glyph]")).toBeNull();
  });

  it("is centred on the name's own line, on Overview and on the other sections", async () => {
    for (const [tab, size, text] of [["overview", 72, "text-orbit-h1"], ["grants", 56, "text-[clamp(26px,3vw,31px)]"]] as const) {
      const host = await mount(await open({}, tab));
      const wrap = header(host).querySelector<HTMLElement>("[data-photo-beside]")!;
      expect(wrap, tab).not.toBeNull();
      // The name's text size, so a line of it can be measured, and half the difference taken off the top.
      expect(wrap.className, tab).toContain(text);
      expect(header(host).querySelector("h1")!.className, tab).toContain(text);
      // Half of (one line of the name, less the circle). The test's page rewrites the sum, so its parts are looked for.
      expect(wrap.style.marginTop, tab).toMatch(new RegExp(`^calc\\(.*1lh - ${size}px.*\\)$`));
      expect(wrap.style.marginTop, tab).toMatch(/0\.5|\/ 2/);
      expect(wrap.parentElement!.className, tab).toContain("items-start");
      // What is inside keeps its own small text.
      if (tab === "overview") expect(wrap.querySelector("[data-photo]")!.className).toContain("text-[13px]");
    }
  });

  it("a photo that does not load gives way to the drawing", async () => {
    const host = await mount(<MePhoto token={OWN_ACCOUNT} photo={{ url: "https://files.example/gone.jpg", source: "upload" }} ring="conic-gradient(red, blue)" size={88} />);
    await act(async () => void host.querySelector("img")!.dispatchEvent(new Event("error")));
    expect(host.querySelector("img")).toBeNull();
    expect(host.querySelector("[data-glyph]")).not.toBeNull();
  });

  it("someone looking at the person's pages sees the photo and nothing to press", async () => {
    const { MeResearchScreen } = await import("@/components/orbit/investigator/me-research-screen");
    const own = (await open()) as ReactElement<Parameters<typeof MeResearchScreen>[0]>;
    const host = await mount(<MeResearchScreen {...own.props} token={viewAsToken("00000000-0000-4000-8000-000000000001")} />);
    const box = header(host).querySelector("[data-photo]")!;
    expect(box.querySelector("img")).not.toBeNull();
    expect(header(host).querySelector("button")).toBeNull();
    expect(header(host).querySelector("input")).toBeNull();
  });
});
