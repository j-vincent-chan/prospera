/** @vitest-environment jsdom */
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, onTestFinished, vi } from "vitest";

const nav = vi.hoisted(() => ({ went: [] as string[] }));
vi.mock("next/link", () => ({ default: ({ children, onClick, ...rest }: { children: ReactNode; onClick?: (e: unknown) => void; href: string }) => <a {...rest} onClick={(e) => { onClick?.(e); if (!e.defaultPrevented) nav.went.push(rest.href); e.preventDefault(); }}>{children}</a> }));

import { holdUnsaved } from "@/components/orbit/morning/unsaved";
import { NoticeTitle, WithNoticeTitle } from "@/components/orbit/today/notice-title";

const notice = { title: "Islet repair", href: "/orbit/opportunities/1" };
const plain = (el: ReactNode) => renderToStaticMarkup(el).replace(/ (class|data-title)="[^"]*"/g, "");

it("links the title inside a sentence, and leaves the sentence as it was", () => {
  expect(plain(<WithNoticeTitle text="Sana is interested in Islet repair." notice={notice} />)).toBe('Sana is interested in <a href="/orbit/opportunities/1">Islet repair</a>.');
  expect(plain(<WithNoticeTitle text="Four new notices." notice={notice} />)).toBe("Four new notices.");
  expect(plain(<WithNoticeTitle text="Islet repair." notice={null} />)).toBe("Islet repair.");
});

it("is plain words for a notice with no page", () => {
  expect(plain(<NoticeTitle notice={{ title: "Islet repair", href: null }} />)).toBe("Islet repair");
});

it("asks before it leaves something unsaved, and only then", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const release = holdUnsaved();
  onTestFinished(async () => {
    release();
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  await act(async () => root.render(<NoticeTitle notice={notice} />));
  const press = () => act(async () => host.querySelector("a")!.click());
  await press();
  expect([confirm.mock.calls.length, nav.went]).toEqual([1, []]);
  confirm.mockReturnValue(true);
  await press();
  expect(nav.went).toEqual([notice.href]);
  release();
  await press();
  expect([confirm.mock.calls.length, nav.went.length]).toEqual([2, 2]);
});
