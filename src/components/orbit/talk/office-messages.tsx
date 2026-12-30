"use client";

import Link from "next/link";
import { SharedTasks, Thread, WriteBox } from "@/components/orbit/talk/conversation";
import { button, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { ORBIT_LABELS, ORBIT_ROOT, opportunityHref, personHref } from "@/lib/orbit/paths";
import type { OfficeTalk } from "@/lib/orbit/talk/model";
import { firstNameOf, MESSAGES_HREF, messagesHref } from "@/lib/orbit/talk/words";
import { cn } from "@/lib/utils/cn";

/** Messages from investigators, on the office's screens (investigator plan, step 9). */
const count = (n: number): string => (n === 1 ? "1 message waits for an answer" : `${n} messages wait for an answer`);

/** A line for each on Today. Nothing is drawn while nobody has written. */
export function OfficeMessagesStrip({ talks, unread = false }: { talks: readonly OfficeTalk[]; unread?: boolean }) {
  if (unread) return <p className="border-t border-orbit-rule py-4 text-[15px] text-orbit-amber">Messages from investigators could not be read just now, so one may be waiting. Reload the page to try again.</p>;
  if (!talks.length) return null;
  const waiting = talks.filter((t) => t.waiting);
  return (
    <section aria-labelledby="office-messages" className="border-t border-orbit-rule pb-6 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6">
        <h2 id="office-messages" className={cn(overline, waiting.length ? "text-orbit-mint" : "text-orbit-muted")}>
          {waiting.length ? count(waiting.length) : "No message waits for an answer"}
        </h2>
        <Link href={MESSAGES_HREF} className={quiet}>
          All messages
        </Link>
      </div>
      {waiting.length ? (
        <ul className="flex flex-col border-b border-orbit-rule">
          {waiting.map((t) => (
            <li key={`${t.investigatorId}:${t.opportunityId}`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-orbit-rule py-3">
              <div className="min-w-0 flex-[1_1_320px]">
                <p className="break-words text-[16px] font-semibold text-orbit-ink">
                  {t.name} <span className="font-normal text-orbit-text">on {t.title}</span>
                </p>
                <p className="mt-0.5 break-words text-[15px] text-orbit-text">“{t.preview}”</p>
                <p className="text-[13px] text-orbit-muted">
                  {t.on} · {t.to ? `To ${t.to}` : "To the whole office"}
                </p>
              </div>
              <Link href={`${messagesHref(t.investigatorId, t.opportunityId)}#office-talk`} className={primary}>
                Answer<span className="sr-only"> {t.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** The conversation beside a pursuit, and on the messages page. A person with no pages here cannot be written to. */
export function OfficeConversation({ talk, tasks }: { talk: OfficeTalk; /** They said they are interested, so a checklist can be shared. */ tasks: boolean }) {
  const first = firstNameOf(talk.name);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <Thread view={talk.view} />
        {talk.reaches ? (
          <WriteBox key={`${talk.investigatorId}:${talk.opportunityId}`} person={talk.investigatorId} opportunityId={talk.opportunityId} title={talk.title} to={first} seen={`${first} sees it on their Today page. No email is sent. Your colleagues can read it too.`} waiting={talk.view.waiting} />
        ) : (
          <p className="text-[14px] text-orbit-text">{first} has no pages here now, so an answer would not reach them. Write by email instead.</p>
        )}
      </div>
      <SharedTasks person={talk.investigatorId} opportunityId={talk.opportunityId} view={talk.view} shared={`${first} and your office both see this and can tick it.`} canAdd={tasks && talk.reaches} />
    </div>
  );
}

export function OfficeMessagesScreen({ talks, shown, unread }: { talks: readonly OfficeTalk[]; shown: OfficeTalk | null; unread: boolean }) {
  const waiting = talks.filter((t) => t.waiting).length;
  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-2.5 pb-7 pt-[clamp(18px,2.4vw,34px)]">
        <p>
          <Link href={ORBIT_ROOT} className={quiet}>
            <span aria-hidden="true">←</span> {ORBIT_LABELS.today}
          </Link>
        </p>
        <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">Messages from investigators.</h1>
        <p className="max-w-[900px] text-orbit-lead text-orbit-text">
          {unread ? "The messages could not be read just now. Reload the page to try again." : talks.length ? `${waiting ? count(waiting) : "No message waits for an answer"}. Everyone in your office sees the same list.` : "Nobody has written yet. When an investigator writes from their own pages, it shows here and on Today."}
        </p>
      </header>
      {shown ? (
        <div className="grid gap-x-12 gap-y-8 min-[901px]:grid-cols-[minmax(260px,340px)_minmax(0,1fr)]">
          <nav aria-label="Conversations" className="min-w-0">
            <ul className="flex flex-col gap-1.5">
              {talks.map((t) => {
                const on = t === shown;
                return (
                  <li key={`${t.investigatorId}:${t.opportunityId}`}>
                    <Link href={`${messagesHref(t.investigatorId, t.opportunityId)}#office-talk`} aria-current={on ? "true" : undefined} className={cn("block rounded-[10px] border px-[18px] py-4 text-orbit-ink hover:text-orbit-ink", on ? "border-orbit-line bg-orbit-raised" : "border-transparent hover:bg-orbit-raised")}>
                      <span className={cn(overline, "block", t.waiting ? "text-orbit-mint" : "text-orbit-muted")}>{t.waiting ? "Waits for an answer" : "Nothing waits"}</span>
                      <span className="mt-1.5 block break-words text-[16px] font-semibold leading-snug">{t.name}</span>
                      <span className="mt-0.5 block break-words text-[14px] text-orbit-text">{t.title}</span>
                      <span className="mt-1 block text-[13px] text-orbit-muted">{t.on}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <section aria-labelledby="office-talk" className="flex min-w-0 max-w-[820px] flex-col gap-5">
            <div>
              <h2 id="office-talk" className="scroll-mt-6 break-words font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
                {shown.name} on {shown.title}
              </h2>
              <div className="flex flex-wrap gap-x-5 pt-1">
                <Link href={opportunityHref(shown.opportunityId)} className={quiet}>
                  The opportunity
                </Link>
                <Link href={personHref(shown.investigatorId)} className={quiet}>
                  {firstNameOf(shown.name)}’s page
                </Link>
              </div>
            </div>
            <OfficeConversation talk={shown} tasks={shown.view.tasks.length > 0} />
          </section>
        </div>
      ) : (
        <p>
          <Link href={ORBIT_ROOT} className={button}>
            Back to {ORBIT_LABELS.today}
          </Link>
        </p>
      )}
    </div>
  );
}
