"use client";

import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import { openComposerAction, sendFollowUpAction, sendMessageAction } from "@/app/actions/orbit-write-actions";
import { OrbitPanel } from "@/components/orbit/orbit-panel";
import { useOrbitToast } from "@/components/orbit/orbit-toast";
import { area, button, field, lines, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { OutreachEmailPreview } from "@/components/outreach/email-preview";
import { PREVIEW_ASSETS, renderOutreachEmail } from "@/lib/email/outreach-email-html";
import { useSubmitTransition } from "@/lib/hooks/use-submit-transition";
import type { WriteMode } from "@/lib/orbit/write/mode";
import type { Composer, ComposerPerson } from "@/lib/orbit/write/model";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * Writing to people (spec §6): one panel for one message to one or several
 * people about one notice. It opens from a row, from the evidence panel, or
 * from the people ticked on an opportunity's page, and later from Today.
 *
 * What is on screen is what will be received. A first message or a nudge is
 * the designed email, drawn for each person by the same function the sender
 * uses (`renderOutreachEmail`), from the fields above it. A reply is plain
 * text, so its text box is the message.
 *
 * Nothing is sent from a list. Send is pressed here, with every message in
 * the panel, and then confirmed once more with the number of emails.
 *
 * The server decides who can be written to and how (`buildComposer`), and
 * decides again when Send is pressed. This component only edits the words.
 */
export type WriteRequest = { opportunityId: string; people: string[] };

type Props = {
  /** Who to write to. Null closes the panel. */
  request: WriteRequest | null;
  onClose: () => void;
  /** Called once messages have gone out, before the panel closes: how many, and whether it was a reply. Today settles its row on this. */
  onSent?: (sent: { count: number; mode: WriteMode; firstNames: string[] }) => void;
};

type Draft = { subject: string; relevant: string; know: string; next: string; why: Record<string, string>; body: string; lookAgain: string };

const draftOf = (c: Composer): Draft => ({
  subject: c.subject,
  relevant: c.parts?.relevant.text ?? "",
  know: c.parts?.know.text ?? "",
  next: c.parts?.next.text ?? "",
  why: Object.fromEntries(c.people.map((p) => [p.id, p.why.text])),
  body: c.reply?.body ?? "",
  lookAgain: c.lookAgain.value,
});

const sameDraft = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);
/** "Maya Chen", "Maya Chen and Theo Shah", "Maya Chen, Theo Shah and Sana Ellis", then a count. */
const namesOf = (people: readonly ComposerPerson[]) => {
  const names = people.map((p) => p.name);
  if (names.length > 3) return `${names.length} people`;
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
};

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Close" className="-mr-2 -mt-1 inline-flex h-11 w-11 flex-none items-center justify-center rounded-md text-orbit-muted hover:text-orbit-ink">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
    </button>
  );
}

/** A labelled text field with where its starting words came from. */
function Part({ label, source, value, onChange, rows = false, missing = null }: { label: string; source?: string; value: string; onChange: (v: string) => void; rows?: boolean; missing?: string | null }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[14px] font-semibold text-orbit-ink">
        {label}
      </label>
      {rows ? <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} className={lines} aria-describedby={`${id}-s`} /> : <input id={id} type="text" value={value} onChange={(e) => onChange(e.target.value)} className={field} aria-describedby={`${id}-s`} />}
      <p id={`${id}-s`} className="text-[13px] text-orbit-muted">
        {missing ? <span className="font-semibold text-orbit-amber">{missing} </span> : null}
        {source}
      </p>
    </div>
  );
}

export function WriteComposer({ request, onClose, onSent }: Props) {
  const [composer, setComposer] = useState<Composer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [refusal, setRefusal] = useState<{ message: string; fixtures: boolean } | null>(null);
  const [sending, start] = useSubmitTransition();
  const toast = useOrbitToast();
  const router = useRouter();
  const id = useId();
  const key = request ? `${request.opportunityId}:${request.people.join(",")}` : null;
  const asked = useRef<string | null>(null);

  // Opening for new people reads the composer afresh. An answer for an earlier request is dropped.
  useEffect(() => {
    asked.current = key;
    setComposer(null);
    setDraft(null);
    setProblem(null);
    setConfirming(false);
    setLeaving(false);
    setRefusal(null);
    if (!request || !key) return;
    openComposerAction(request)
      .then((res) => {
        if (asked.current !== key) return;
        if (!res.ok) return setProblem(res.error);
        setComposer(res.composer);
        setDraft(draftOf(res.composer));
      })
      .catch(() => {
        if (asked.current === key) setProblem("The message could not be prepared. Try again.");
      });
    // `key` stands for the request: the same people on the same notice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const shown = useDeferredValue(draft);
  const previews = useMemo(() => {
    if (!composer?.parts || !shown) return new Map<string, string>();
    return new Map(
      composer.people.map((p) => {
        const why = shown.why[p.id]?.trim() ?? "";
        return [p.id, renderOutreachEmail({ subject: shown.subject, preheader: why, greeting: `Dear Dr. ${p.lastName},`, relevant: shown.relevant, whyYou: why, know: shown.know.trim() || null, next: shown.next, card: composer.card, sender: composer.sender, community: p.community, urls: { interested: "#", pass: "#" }, assets: PREVIEW_ASSETS })] as const;
      }),
    );
  }, [composer, shown]);

  if (!request) return <OrbitPanel open={false} onClose={onClose} label="Write">{null}</OrbitPanel>;

  const edited = Boolean(composer && draft && !sameDraft(draft, draftOf(composer)));
  // Closing with words written asks once, so a slip of the hand does not lose them.
  const close = () => (edited && !leaving && !sending ? setLeaving(true) : onClose());
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setConfirming(false);
    setRefusal(null);
  };

  const head = (eyebrow: string, title: string | null) => (
    <div className="flex items-start gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className={cn(overline, "text-orbit-blue")}>{eyebrow}</p>
        {title ? <h2 className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">{title}</h2> : null}
      </div>
      <CloseButton onClick={close} />
    </div>
  );

  if (problem) {
    return (
      <OrbitPanel open onClose={onClose} label="Write">
        {head("Write", null)}
        <p role="alert" className="text-[15px] text-orbit-ink">
          {problem}
        </p>
        <p>
          <button type="button" className={button} onClick={onClose}>
            Close
          </button>
        </p>
      </OrbitPanel>
    );
  }

  if (!composer || !draft) {
    return (
      <OrbitPanel open onClose={onClose} label="Write">
        {head("Write", null)}
        <p role="status" className="text-[15px] text-orbit-text">
          Preparing the message…
        </p>
      </OrbitPanel>
    );
  }

  const { people, mode } = composer;
  const several = people.length > 1;
  const unwritten = mode === "reply" ? [] : people.filter((p) => !draft.why[p.id]?.trim());
  const replyEmpty = mode === "reply" && (!draft.body.trim() || draft.body.trim() === composer.reply?.start.trim());
  const blocked = !draft.subject.trim()
    ? "The message needs a subject."
    : mode === "reply"
      ? replyEmpty
        ? "Write your reply first."
        : null
      : !draft.relevant.trim() || !draft.next.trim()
        ? "The message needs its opening and its closing line."
        : unwritten.length
          ? `Write the line about why for ${unwritten.map((p) => p.firstName).join(", ")} first.`
          : null;
  const lookAgain = draft.lookAgain && draft.lookAgain !== composer.lookAgain.standard ? draft.lookAgain : null;

  const send = () =>
    start(async () => {
      setRefusal(null);
      let res: Awaited<ReturnType<typeof sendMessageAction>>;
      try {
        res =
          mode === "reply"
            ? await sendFollowUpAction({ opportunityId: composer.opportunityId, investigatorId: people[0]!.id, subject: draft.subject, body: draft.body, lookAgain })
            : await sendMessageAction({ opportunityId: composer.opportunityId, mode: mode === "nudge" ? "nudge" : "first", people: people.map((p) => ({ investigatorId: p.id, why: draft.why[p.id] ?? "" })), subject: draft.subject, relevant: draft.relevant, know: draft.know, next: draft.next, lookAgain });
      } catch {
        setConfirming(false);
        return setRefusal({ message: "That did not go through, and it is not certain what was sent. Close this and look at where each person stands before trying again.", fixtures: false });
      }
      setConfirming(false);
      if (!res.ok) return setRefusal({ message: res.error, fixtures: "fixtures" in res && res.fixtures === true });
      const missed = res.failed.length ? ` Not sent: ${res.failed.map((f) => `${f.name} (${f.error})`).join("; ")}.` : "";
      toast({ message: `${res.sent === 1 ? "1 message sent" : `${res.sent} messages sent`}${mode === "reply" ? `. ${people[0]!.firstName}’s answer stands as it was.` : "."}${missed}`, tone: res.failed.length ? "error" : "default" });
      if (res.sent > 0 && mode) onSent?.({ count: res.sent, mode, firstNames: people.map((p) => p.firstName) });
      router.refresh();
      onClose();
    });

  const sendLabel = mode === "reply" ? `Send reply to ${people[0]?.firstName ?? ""}` : several ? `Send ${people.length} messages` : `Send to ${people[0]?.firstName ?? ""}`;

  return (
    <OrbitPanel open onClose={close} label={composer.eyebrow}>
      {head(composer.eyebrow, composer.title)}

      {composer.check.length ? (
        <section aria-labelledby={`${id}-check`} className="flex flex-col gap-2 border-l-2 border-orbit-amber pl-3.5">
          <h3 id={`${id}-check`} className={cn(overline, "text-orbit-amber")}>
            Before you send · for you only
          </h3>
          <ul className="flex flex-col gap-1.5 text-[14px] leading-[1.5] text-orbit-text">
            {composer.check.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {composer.leftOut.length ? (
        <section aria-labelledby={`${id}-out`} className="flex flex-col gap-2 border-t border-orbit-rule pt-4">
          <h3 id={`${id}-out`} className={cn(overline, "text-orbit-muted")}>
            {people.length ? "Not in this message" : "Cannot be written to from here"}
          </h3>
          <ul className="flex flex-col gap-1.5 text-[14px] leading-[1.5]">
            {composer.leftOut.map((o) => (
              <li key={`${o.name}-${o.reason}`}>
                <b className="font-semibold text-orbit-ink">{o.name}.</b> <span className="text-orbit-text">{o.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!mode || !people.length ? (
        <p>
          <button type="button" className={button} onClick={onClose}>
            Close
          </button>
        </p>
      ) : (
        <>
          {composer.conversation.length ? (
            <section aria-labelledby={`${id}-talk`} className="flex flex-col gap-2 border-t border-orbit-rule pt-4">
              <h3 id={`${id}-talk`} className={cn(overline, "text-orbit-muted")}>
                The conversation so far
              </h3>
              <ul className="flex flex-col gap-2.5">
                {composer.conversation.map((c, i) => (
                  <li key={`${c.head}-${i}`} className="text-[14px]">
                    <span className="block font-orbit-mono text-[11.5px] uppercase tracking-[0.05em] text-orbit-muted">{c.head}</span>
                    {c.body ? <span className="text-orbit-text">{c.body}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby={`${id}-msg`} className="flex flex-col gap-4 border-t border-orbit-rule pt-4">
            <h3 id={`${id}-msg`} className={cn(overline, "text-orbit-muted")}>
              {mode === "reply" ? "Your reply, as it will arrive" : several ? "The same for everyone" : "The message"}
            </h3>
            <Part label="Subject" value={draft.subject} onChange={(v) => set({ subject: v })} />
            {mode === "reply" ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${id}-body`} className="text-[14px] font-semibold text-orbit-ink">
                  To {people[0]!.name} <span className="font-normal text-orbit-muted">· {people[0]!.email}</span>
                </label>
                <textarea id={`${id}-body`} value={draft.body} onChange={(e) => set({ body: e.target.value })} className={area} aria-describedby={`${id}-body-s`} />
                <p id={`${id}-body-s`} className="flex items-center gap-2 text-[13px] text-orbit-muted">
                  A plain starting text.
                  <HelpMark about="What is sent">Everything in this box is sent, and nothing else.</HelpMark>
                </p>
              </div>
            ) : (
              <>
                <Part rows label="Why this notice" source={composer.parts?.relevant.source} value={draft.relevant} onChange={(v) => set({ relevant: v })} />
                <Part rows label="What to know before deciding" source={`${composer.parts?.know.source ?? ""} · leave empty to leave it out`} value={draft.know} onChange={(v) => set({ know: v })} />
                <Part rows label="The next step" source={composer.parts?.next.source} value={draft.next} onChange={(v) => set({ next: v })} />
              </>
            )}
          </section>

          {mode !== "reply"
            ? people.map((p) => (
                <section key={p.id} aria-label={`The message to ${p.name}`} className="flex flex-col gap-3 border-t border-orbit-rule pt-4">
                  <h3 className="text-[15px] font-[620] text-orbit-ink">
                    {p.name} <span className="break-all font-normal text-orbit-muted">· {p.email}</span>
                  </h3>
                  <Part rows label={`Why ${p.firstName}`} source={p.why.source} missing={draft.why[p.id]?.trim() ? null : "Still to write."} value={draft.why[p.id] ?? ""} onChange={(v) => set({ why: { ...draft.why, [p.id]: v } })} />
                  <p className="flex items-center gap-2 text-[13px] text-orbit-muted">
                    As {p.firstName} will receive it.
                    <HelpMark about="The two buttons">They do nothing in this preview.</HelpMark>
                  </p>
                  <OutreachEmailPreview html={previews.get(p.id) ?? ""} title={`The message as ${p.name} will receive it`} />
                </section>
              ))
            : null}

          <section aria-labelledby={`${id}-again`} className="flex flex-col gap-1.5 border-t border-orbit-rule pt-4">
            <label id={`${id}-again`} htmlFor={`${id}-date`} className="text-[14px] font-semibold text-orbit-ink">
              Look again on
            </label>
            <input id={`${id}-date`} type="date" value={draft.lookAgain} min={composer.lookAgain.min} onChange={(e) => set({ lookAgain: e.target.value })} className={cn(field, "max-w-[220px]")} aria-describedby={`${id}-date-s`} />
            <p id={`${id}-date-s`} className="flex items-center gap-2 text-[13px] text-orbit-muted">
              The team’s usual wait for an answer.
              <HelpMark about="Choosing another day">Choose another and it is kept on the match.</HelpMark>
            </p>
          </section>

          <section aria-label="Send" className="flex flex-col gap-3 border-t border-orbit-rule pt-4">
            <ul className="flex flex-col gap-1 text-[13px] leading-[1.5] text-orbit-muted">
              {composer.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
            {refusal ? (
              <p role="alert" className={cn("border-l-2 pl-3 text-[15px] text-orbit-ink", refusal.fixtures ? "border-orbit-blue" : "border-orbit-red")}>
                {refusal.message}
              </p>
            ) : null}
            {leaving ? (
              <div role="alert" className="flex flex-col gap-2">
                <p className="text-[15px] text-orbit-ink">Close without sending? What you wrote here is not kept.</p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <button type="button" className={button} onClick={() => setLeaving(false)}>
                    Keep writing
                  </button>
                  <button type="button" className={quiet} onClick={onClose}>
                    Close without sending
                  </button>
                </div>
              </div>
            ) : confirming ? (
              <div role="alert" className="flex flex-col gap-2">
                <p className="text-[15px] text-orbit-ink">
                  This sends {people.length === 1 ? "1 email" : `${people.length} emails`} now, to {namesOf(people)}. {people.length === 1 ? "It" : "They"} cannot be recalled.
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <button type="button" className={primary} disabled={sending} onClick={send}>
                    {sending ? "Sending…" : "Send now"}
                  </button>
                  <button type="button" className={quiet} disabled={sending} onClick={() => setConfirming(false)}>
                    Not yet
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {blocked ? <p className="text-[14px] text-orbit-amber">{blocked}</p> : null}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <button type="button" className={primary} disabled={Boolean(blocked)} onClick={() => setConfirming(true)}>
                    {sendLabel}
                  </button>
                  <button type="button" className={quiet} onClick={close}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </OrbitPanel>
  );
}
