"use client";

/**
 * The strategist's page for the brief (plan PR 9): a dry run. For every
 * person in the directory it says whether they would get a brief, what it
 * would hold, and why. Nothing on this page sends anything.
 *
 * "See the email" shows one person's brief as it would look. Approving a
 * first brief is offered only there, under the email, so the person who
 * approves has seen it. Approval records a name and a date; the scheduled
 * run does the sending, and only once the team's switch is on.
 */
import Link from "next/link";
import { useState } from "react";
import { approveBriefAction, previewBriefAction, withdrawBriefApprovalAction } from "@/app/actions/orbit-brief-actions";
import { overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { OutreachEmailPreview } from "@/components/outreach/email-preview";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { CADENCE_WORD, type BriefAction, type BriefPlan, type BriefRow } from "@/lib/orbit/brief/model";
import { ORBIT_LABELS, opportunityHref, personHref } from "@/lib/orbit/paths";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

const GROUPS: Array<{ action: BriefAction; title: string; note: string }> = [
  { action: "send", title: "Would be sent on the next run", note: "Approved, due, and nothing stops it." },
  { action: "approve", title: "Wait for a person to approve the first one", note: "See the email, then approve it underneath." },
  { action: "wait", title: "Held, or not due yet", note: "Would go, but not on the next run." },
  { action: "skip", title: "Would not be sent", note: "A rule stops it, or there is nothing to send." },
];

type Shown = { state: "loading" } | { state: "ready"; html: string | null } | { state: "failed"; error: string };

function Row({ row, community }: { row: BriefRow; community: string | null }) {
  const { pending, write } = useOrbitWrite();
  const [shown, setShown] = useState<Shown | null>(null);
  const first = row.name.trim().split(/\s+/)[0] || row.name;

  const see = async () => {
    if (shown) return setShown(null);
    setShown({ state: "loading" });
    const result = await previewBriefAction({ investigatorId: row.investigatorId }).catch(() => null);
    setShown(result?.ok ? { state: "ready", html: result.html } : { state: "failed", error: result && !result.ok ? result.error : "The email could not be built." });
  };

  return (
    <li className="border-t border-orbit-rule py-4">
      <div className="grid gap-x-8 gap-y-2 min-[900px]:grid-cols-[minmax(0,220px)_minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <Link href={personHref(row.investigatorId, community)} className="inline-flex min-h-[44px] items-center text-[16px] font-semibold text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4">
            {row.name}
          </Link>
          <p className="m-0 text-[13.5px] text-orbit-muted">{row.cadence === "never" ? "Chose: never" : `${CADENCE_WORD[row.cadence]}${row.approved ? " · first one approved" : ""}`}</p>
        </div>
        <div>
          <p className={cn(overline, "m-0 text-orbit-muted")}>Would get</p>
          {row.items.length ? (
            <ul className="m-0 mt-1 list-none p-0">
              {row.items.map((i) => (
                <li key={i.id} className="flex min-h-[44px] flex-wrap items-center gap-x-2 text-[14.5px] leading-normal text-orbit-text">
                  <Link href={opportunityHref(i.id, community)} className="inline-flex min-h-[44px] items-center font-semibold text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4">
                    {i.title}
                  </Link>
                  <span className="text-orbit-muted">{i.kind === "sent" ? "sent, no answer yet" : "found, no one told"}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mb-0 mt-1 text-[14.5px] text-orbit-muted">Nothing.</p>
          )}
        </div>
        <div>
          <p className={cn(overline, "m-0 text-orbit-muted")}>Why</p>
          <p className="mb-0 mt-1 text-[14.5px] leading-normal text-orbit-text">{row.reason}</p>
        </div>
      </div>

      {row.items.length ? (
        <div className="mt-1 flex flex-wrap items-center gap-x-4">
          <button type="button" onClick={see} aria-expanded={Boolean(shown)} className={quiet}>
            {shown ? "Hide the email" : `See ${first}’s email`}
          </button>
          {row.approved ? (
            <button type="button" disabled={pending} onClick={() => write(() => withdrawBriefApprovalAction({ investigatorId: row.investigatorId }), () => ({ message: `Approval taken back. Nothing goes to ${first} until someone approves again.` }))} className={quiet}>
              Take back the approval
            </button>
          ) : null}
        </div>
      ) : null}

      {shown ? (
        <div className="mt-2 max-w-[700px]">
          {shown.state === "loading" ? <p className="m-0 text-[14px] text-orbit-muted">Building the email…</p> : null}
          {shown.state === "failed" ? <p className="m-0 text-[14px] text-orbit-amber">{shown.error}</p> : null}
          {shown.state === "ready" && shown.html ? (
            <>
              <p className="mb-2 mt-0 text-[13.5px] leading-normal text-orbit-muted">
                As it would look today. The answer buttons go nowhere here: a real brief carries a personal link made when it is sent. The real one also leaves out anything {first} has already answered privately, which this page is never shown.
              </p>
              <OutreachEmailPreview html={shown.html} title={`The brief for ${row.name}`} />
              {row.action === "approve" ? (
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
                  <button type="button" disabled={pending} onClick={() => write(() => approveBriefAction({ investigatorId: row.investigatorId }), () => ({ message: `Approved. ${first}’s first brief can go on the next run, once the brief is on for the team.` }))} className={primary}>
                    {pending ? "Saving…" : `Approve ${first}’s first brief`}
                  </button>
                  <span className="text-[13.5px] text-orbit-muted">Approving sends nothing now.</span>
                </div>
              ) : null}
            </>
          ) : null}
          {shown.state === "ready" && !shown.html ? <p className="m-0 text-[14px] text-orbit-muted">There is nothing to put in it.</p> : null}
        </div>
      ) : null}
    </li>
  );
}

export function BriefScreen({ plan, community }: { plan: BriefPlan; community: string | null }) {
  return (
    <div className="mx-auto w-full max-w-[1380px]">
      <p className={cn(overline, "m-0 text-orbit-blue")}>The brief · a dry run</p>
      <h1 className="mb-0 mt-2 font-orbit-serif text-[clamp(32px,4.4vw,54px)] font-[520] leading-[1.04] tracking-[-0.03em] text-orbit-ink">Who would get what, and why.</h1>
      <p className="mb-0 mt-4 flex max-w-[760px] items-center gap-2 text-[16px] leading-relaxed text-orbit-text">
        The brief is one email to an investigator with up to three opportunities. This page only works it out. Nothing here sends an email.
        <HelpMark about="What goes in one">What this office sent them and they have not answered, then what Prospera found.</HelpMark>
      </p>

      {!plan.available ? (
        <p className="mb-0 mt-6 max-w-[760px] text-[15px] text-orbit-amber">The brief is not set up yet. It needs a database change that has not been applied (20261227100000_investigator_briefs.sql).</p>
      ) : (
        <>
          <p role="status" className={cn("mb-0 mt-5 max-w-[760px] border-l-2 pl-4 text-[15px] leading-normal", plan.teamOn ? "border-orbit-mint text-orbit-ink" : "border-orbit-amber text-orbit-ink")}>
            {plan.teamOn
              ? "The brief is on for this team. The weekly run sends to the people in the first group below."
              : "The brief is off for this team, so the weekly run sends nothing. You can still see each email and approve first ones, ready for when it is switched on."}
          </p>
          <p className="mb-0 mt-3 text-[14.5px] text-orbit-muted">{plan.summary}</p>

          {GROUPS.map((g) => {
            const rows = plan.rows.filter((r) => r.action === g.action);
            if (!rows.length) return null;
            return (
              <section key={g.action} aria-labelledby={`brief-${g.action}`} className="mt-9">
                <h2 id={`brief-${g.action}`} className="m-0 font-orbit-serif text-[24px] font-[520] leading-tight tracking-[-0.02em] text-orbit-ink">
                  {g.title} · {rows.length}
                </h2>
                <p className="mb-2 mt-1 text-[14px] text-orbit-muted">{g.note}</p>
                <ul className="m-0 list-none border-b border-orbit-rule p-0">
                  {rows.map((r) => (
                    <Row key={r.investigatorId} row={r} community={community} />
                  ))}
                </ul>
              </section>
            );
          })}
          {!plan.rows.length ? <p className="mb-0 mt-6 text-[15px] text-orbit-text">Nobody is in the directory.</p> : null}
        </>
      )}
      <p className="mb-0 mt-8">
        <Link href="/orbit/people" className={quiet}>
          ← {ORBIT_LABELS.people}
        </Link>
      </p>
    </div>
  );
}
