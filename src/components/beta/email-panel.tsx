"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils/cn";
import { arrow, field, headline, lead, primary } from "./styles";

/**
 * Takes the hidden state out of the tab order and away from a screen reader. This version of React passes `inert`
 * through only as a string, and its types only allow a boolean, hence the cast.
 */
const INERT = { inert: "" } as unknown as HTMLAttributes<HTMLDivElement>;

/**
 * The middle of a page that asks for one email address: the words, the
 * field and the button, and what takes their place once the address has been
 * sent. Used by the waitlist and by the page an invitation opens.
 *
 * The two states share one cell (`.beta-swap`), so the logo above and the
 * line below stay where they are when one gives way to the other. Nothing
 * reloads and nothing leaves the page. A failed request keeps what was typed.
 *
 * The request is JSON to `endpoint`, which answers `{ ok }` or
 * `{ ok: false, error }` with a sentence fit to show.
 */
export function EmailPanel({
  endpoint,
  intro,
  fieldLabel,
  placeholder,
  submitLabel,
  doneTitle,
  doneBody,
  defaultEmail = "",
}: {
  endpoint: string;
  /** The label, the headline and the sentence above the field. */
  intro: ReactNode;
  /** Read aloud for the field; the placeholder is what is seen. */
  fieldLabel: string;
  placeholder: string;
  submitLabel: string;
  doneTitle: string;
  doneBody: ReactNode;
  defaultEmail?: string;
}) {
  const emailId = useId();
  const errorId = useId();
  const [email, setEmail] = useState(defaultEmail);
  const [trap, setTrap] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const doneHeading = useRef<HTMLHeadingElement>(null);

  // Someone using a keyboard or a screen reader is taken to the confirmation, not left on a button that is gone.
  useEffect(() => {
    if (done) doneHeading.current?.focus({ preventScroll: true });
  }, [done]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const value = email.trim();
    if (!value || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError(value ? "Enter a valid email address." : "Enter your email address.");
      input.current?.focus();
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: value, company: trap }),
      });
      const answer = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (response.ok && answer?.ok) {
        setDone(true);
      } else {
        setError(answer?.error ?? "Something went wrong. Please try again.");
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="beta-swap mt-11 w-full">
      <div data-shown={!done} {...(done ? INERT : {})} className="flex flex-col items-center">
        {intro}
        <form noValidate onSubmit={submit} className="mt-9 flex w-full max-w-[420px] flex-col">
          <label htmlFor={emailId} className="sr-only">
            {fieldLabel}
          </label>
          <input
            ref={input}
            id={emailId}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
            maxLength={254}
            placeholder={placeholder}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError(null);
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className={field}
          />
          {/*
            The message opens under the field it is about, and the button moves down to make room, smoothly. The
            paragraph is always here, so a screen reader hears the message when it is filled in.
          */}
          <div data-open={error ? "true" : "false"} className="beta-reveal">
            <p id={errorId} role="alert" className="min-h-0 overflow-hidden text-left text-[13.5px] leading-[20px] text-orbit-red">
              {error ? <span className="block pt-2">{error}</span> : null}
            </p>
          </div>
          {/* Not for people: off the page, out of the tab order, hidden from a screen reader. A program that fills it in is not stored. */}
          <div aria-hidden className="absolute left-[-9999px] top-auto h-px w-px overflow-hidden">
            <label>
              Company
              <input type="text" name="company" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
            </label>
          </div>
          <button type="submit" disabled={busy} aria-busy={busy || undefined} className={cn(primary, "mt-3")}>
            <span>{submitLabel}</span>
            {/* The arrow and the spinner take the same room, so the label does not move when one replaces the other. */}
            <span aria-hidden className="inline-flex w-[18px] justify-center">
              {busy ? (
                <span className="h-[15px] w-[15px] animate-spin rounded-full border-2 border-orbit-act-ink/25 border-t-orbit-act-ink" />
              ) : (
                <span className={arrow}>→</span>
              )}
            </span>
            {busy ? <span className="sr-only">Sending</span> : null}
          </button>
        </form>
      </div>

      <div data-shown={done} {...(done ? {} : INERT)} className="beta-done flex flex-col items-center justify-center">
        <span className="flex h-[52px] w-[52px] items-center justify-center rounded-full border border-orbit-mint/35 bg-orbit-mint/[0.07] text-orbit-mint">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path className="beta-tick" d="M5 12.5l4.6 4.6L19 7.4" />
          </svg>
        </span>
        <h1 ref={doneHeading} tabIndex={-1} className={cn(headline, "mt-7 outline-none")}>
          {doneTitle}
        </h1>
        <div role="status" className={cn(lead, "mt-4")}>
          {doneBody}
        </div>
      </div>
    </div>
  );
}
