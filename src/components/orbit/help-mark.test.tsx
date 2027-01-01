/**
 * @vitest-environment jsdom
 *
 * The "?" beside a heading: its words are in the page for a screen reader,
 * hidden until it is hovered, focused or tapped, and it says what it explains.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, onTestFinished } from "vitest";
import { HelpMark } from "@/components/orbit/help-mark";

function render() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <HelpMark about="Why these">
        Fit never decides the order.
      </HelpMark>,
    );
  });
  onTestFinished(() => {
    act(() => root.unmount());
    host.remove();
  });
  const mark = host.querySelector<HTMLButtonElement>("button[data-help]")!;
  const bubble = host.querySelector<HTMLElement>('[role="tooltip"]')!;
  return { host, mark, bubble };
}

describe("HelpMark", () => {
  it("keeps the explanation in the page and names what it explains", () => {
    const { mark, bubble } = render();
    expect(bubble.textContent).toBe("Fit never decides the order.");
    // Read out with the button, so hiding it visually loses nothing.
    expect(mark.getAttribute("aria-describedby")).toBe(bubble.id);
    expect(mark.textContent).toContain("Why these: explain");
    expect(mark.title).toBe("Why these");
  });

  it("is hidden until it is hovered, focused or tapped", () => {
    const { mark, bubble } = render();
    expect(bubble.className).toContain("hidden");
    expect(bubble.className).toContain("group-hover/help:block");
    expect(bubble.className).toContain("group-focus-within/help:block");
    expect(mark.getAttribute("aria-expanded")).toBe("false");

    // A tap: no hover on a phone.
    act(() => mark.click());
    expect(bubble.className).toContain("block");
    expect(bubble.className).not.toContain("hidden");
    expect(mark.getAttribute("aria-expanded")).toBe("true");

    act(() => mark.click());
    expect(bubble.className).toContain("hidden");
  });

  it("closes on Escape and when the mark loses focus", () => {
    const { mark, bubble } = render();
    act(() => mark.click());
    expect(bubble.className).not.toContain("hidden");

    act(() => {
      mark.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(bubble.className).toContain("hidden");

    act(() => mark.click());
    act(() => {
      // React's onBlur listens for focusout, which is the one that bubbles.
      mark.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(bubble.className).toContain("hidden");
  });
});
