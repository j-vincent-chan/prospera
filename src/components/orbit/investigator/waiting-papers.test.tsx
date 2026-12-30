/**
 * @vitest-environment jsdom
 *
 * "Is this yours?" as it is used. Everyone here is invented.
 */
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";

const calls = vi.hoisted(() => [] as unknown[]);
vi.mock("@/app/actions/orbit-investigator-actions", () => ({
  answerWaitingPaperAction: async (i: unknown) => (calls.push(i), { ok: true }),
  undoWaitingPaperAction: async (i: unknown) => (calls.push({ undo: i }), { ok: true }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { WaitingPapers } from "@/components/orbit/investigator/waiting-papers";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";

const list = { rows: [{ id: "a", title: "A paper", authors: "Chen M", line: "2024", href: "https://pubmed.ncbi.nlm.nih.gov/1/" }], more: 0 };
const none = { rows: [], more: 0 };

async function mount() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
  });
  const show = (child: ReactElement) =>
    act(async () =>
      root.render(
        <OrbitSurfaceProvider fontVariables="font-a">
          <OrbitToastProvider>{child}</OrbitToastProvider>
        </OrbitSurfaceProvider>,
      ),
    );
  return { host, show };
}
const button = (word: string) => Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.startsWith(word))!;
const press = (el: Element) => act(async () => void el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));

it("is not there when nothing waits", async () => {
  const { host, show } = await mount();
  await show(<WaitingPapers token="me" list={none} office="Research Development" />);
  expect(host.querySelector("[data-waiting]")).toBeNull();
});

it("keeps an answer, holds the keyboard's place, offers the way back, and says when the list is done", async () => {
  const { host, show } = await mount();
  await show(<WaitingPapers token="me" list={list} office="Research Development" />);
  await press(button("Not mine"));
  expect(calls).toEqual([{ token: "me", id: "a", answer: "not_mine" }]);
  expect(document.activeElement?.id).toBe("waiting-heading");
  await show(<WaitingPapers token="me" list={none} office="Research Development" />);
  expect(host.textContent).toContain("That is all of them.");
  await press(button("Undo"));
  expect(calls[1]).toEqual({ undo: { token: "me", id: "a", answer: "not_mine" } });
});

it("says an answer does not change the record where the record is Atlas's", async () => {
  const { host, show } = await mount();
  await show(<WaitingPapers token="me" list={list} office="Research Development" />);
  expect(host.textContent).not.toContain("Atlas");
  await show(<WaitingPapers token="me" list={list} office="Research Development" fromAtlas />);
  expect(host.textContent).toContain("kept by Atlas");
});
