/**
 * @vitest-environment jsdom
 *
 * The small round picture of a person, and the control on a person's page
 * that puts a photo up or takes it away. Every name here is invented.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const world = vi.hoisted(() => ({ uploads: [] as FormData[], removed: [] as unknown[], answer: null as unknown }));
vi.mock("@/app/actions/orbit-photo-actions", () => ({
  uploadPersonPhotoAction: async (form: FormData) => (world.uploads.push(form), world.answer ?? { ok: true, url: "https://files.example/new.jpg?token=t" }),
  removePersonPhotoAction: async (input: unknown) => (world.removed.push(input), world.answer ?? { ok: true }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { PersonPhotoControl } from "@/components/orbit/people/person-photo";
import { PersonAvatar } from "@/components/orbit/person-avatar";
import type { PersonPhoto } from "@/lib/orbit/photos";

async function mount(node: React.ReactNode) {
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
        <OrbitToastProvider>{node}</OrbitToastProvider>
      </OrbitSurfaceProvider>,
    ),
  );
  return host;
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const click = (el: Element | null | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
const named = (host: ParentNode, name: string) => Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) => text(b) === name);
const file = (name: string, type: string, size = 2000) => new File([new Uint8Array(size)], name, { type });
async function pick(host: ParentNode, f: File) {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [f] });
  await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
}

beforeEach(() => {
  world.uploads = [];
  world.removed = [];
  world.answer = null;
});

describe("a person's round picture", () => {
  it("is their photo when they have one", () => {
    const html = renderToString(<PersonAvatar name="Maya Chen" photo="https://profiles.example/maya" />);
    expect(html).toContain('data-avatar="photo"');
    expect(html).toContain('src="https://profiles.example/maya"');
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).toContain('aria-hidden="true"');
  });

  it("is the ring with their initials when they have none", () => {
    const html = renderToString(<PersonAvatar name="Maya Chen, PhD" photo={null} />);
    expect(html).toContain('data-avatar="ring"');
    expect(html).toContain(">MC<");
    expect(html).not.toContain("<img");
  });

  it("shows the ring at once under a photo, until the photo arrives", async () => {
    // A slow photo server leaves nobody as an empty circle.
    const html = renderToString(<PersonAvatar name="Maya Chen" photo="https://profiles.example/slow" />);
    expect(html).toContain(">MC<");
    expect(html).toContain("<img");
    const host = await mount(<PersonAvatar name="Maya Chen" photo="https://profiles.example/slow" />);
    expect(text(host)).toBe("MC");
    await act(async () => void host.querySelector("img")!.dispatchEvent(new Event("load")));
    expect(host.querySelector("img")).not.toBeNull();
    expect(text(host)).toBe("");
    expect(host.querySelector("[data-avatar]")!.getAttribute("data-avatar")).toBe("photo");
  });

  it("gives way to the ring when the photo does not load", async () => {
    const host = await mount(<PersonAvatar name="Maya Chen" photo="https://profiles.example/gone" />);
    await act(async () => void host.querySelector("img")!.dispatchEvent(new Event("error")));
    expect(host.querySelector("[data-avatar]")!.getAttribute("data-avatar")).toBe("ring");
    expect(text(host)).toBe("MC");
  });
});

describe("the photo on a person's page", () => {
  const control = (photo: PersonPhoto | null) => <PersonPhotoControl id="00000000-0000-4000-8000-000000000001" name="Maya Chen" photo={photo} mini={null} />;

  it("says where the picture comes from, and offers Remove only for an uploaded one", async () => {
    const ring = await mount(control(null));
    expect(text(ring)).toContain("No photo on file, so the ring stands in");
    expect(named(ring, "Upload a photo")).toBeTruthy();
    expect(named(ring, "Remove photo")).toBeUndefined();

    const profiles = await mount(control({ url: "https://profiles.example/maya", source: "profiles" }));
    expect(text(profiles)).toContain("From UCSF Profiles");
    expect(named(profiles, "Remove photo")).toBeUndefined();

    const uploaded = await mount(control({ url: "https://files.example/maya.jpg", source: "upload" }));
    expect(text(uploaded)).toContain("Uploaded here");
    expect(named(uploaded, "Replace photo")).toBeTruthy();
    expect(named(uploaded, "Remove photo")).toBeTruthy();
  });

  it("puts a chosen picture up for this person and shows it at once", async () => {
    const host = await mount(control(null));
    await pick(host, file("maya.png", "image/png"));
    expect(world.uploads).toHaveLength(1);
    expect(world.uploads[0]!.get("investigatorId")).toBe("00000000-0000-4000-8000-000000000001");
    expect((world.uploads[0]!.get("file") as File).name).toBe("maya.png");
    expect(host.querySelector("img")!.getAttribute("src")).toBe("https://files.example/new.jpg?token=t");
    expect(text(host)).toContain("Uploaded here");
    expect(document.body.textContent).toContain("Photo saved for Maya Chen.");
  });

  it("turns away a file that is too large or not a picture, before anything is sent", async () => {
    const host = await mount(control(null));
    await pick(host, file("maya.pdf", "application/pdf"));
    expect(text(host.querySelector('[role="alert"]'))).toBe("Choose a JPEG, PNG or WebP picture.");
    await pick(host, file("maya.jpg", "image/jpeg", 5 * 1024 * 1024 + 1));
    expect(text(host.querySelector('[role="alert"]'))).toBe("A photo must be 5 MB or smaller.");
    expect(world.uploads).toEqual([]);
  });

  it("takes an uploaded photo away, and the ring stands in until the page is read again", async () => {
    const host = await mount(control({ url: "https://files.example/maya.jpg", source: "upload" }));
    await click(named(host, "Remove photo"));
    expect(world.removed).toEqual([{ investigatorId: "00000000-0000-4000-8000-000000000001" }]);
    expect(host.querySelector("[data-photo]")!.getAttribute("data-photo")).toBe("ring");
    expect(document.body.textContent).toContain("Uploaded photo removed for Maya Chen.");
  });

  it("changes nothing on the page when the upload is refused, and says why", async () => {
    world.answer = { ok: false, error: "Photos need a database change that has not been applied yet (investigator_photos). Nothing was saved." };
    const host = await mount(control({ url: "https://profiles.example/maya", source: "profiles" }));
    await pick(host, file("maya.webp", "image/webp"));
    expect(host.querySelector("img")!.getAttribute("src")).toBe("https://profiles.example/maya");
    expect(text(host)).toContain("From UCSF Profiles");
    expect(document.body.textContent).toContain("has not been applied yet (investigator_photos)");
  });
});
