"use client";

import Link from "next/link";
import { useLooking, useMeKey } from "@/components/orbit/investigator/me-key";
import { Thread, WriteBox } from "@/components/orbit/talk/conversation";
import { fold, foldSummary, overline, quiet } from "@/components/orbit/opportunity/styles";
import { opportunityPath } from "@/lib/orbit/links/paths";
import type { MeTalk, MeTalkRow } from "@/lib/orbit/talk/model";
import { cn } from "@/lib/utils/cn";

/** Messages on the investigator's own pages (investigator plan, step 9). */
const EMAIL = "Answers sent by ordinary email do not show here.";

function Row({ t, open }: { t: MeTalkRow; open: boolean }) {
  const token = useMeKey();
  const last = t.view.lines[t.view.lines.length - 1];
  return (
    <details open={open} data-talk={t.id} className={fold}>
      <summary className={cn(foldSummary, "py-2")}>
        <span aria-hidden="true" className="text-orbit-muted group-open:rotate-90">
          ›
        </span>
        <span className="min-w-0 break-words">
          {t.title}
          <span className="block text-[13.5px] font-normal text-orbit-text">{last?.mine ? `You wrote on ${t.on}` : `${last?.who ?? t.to} wrote on ${t.on}`}</span>
        </span>
      </summary>
      <div className="flex max-w-[760px] flex-col gap-4 pb-6 pt-2">
        <Thread view={t.view} />
        <WriteBox person={token} opportunityId={t.id} title={t.title} to={t.to} seen={t.seen} waiting={t.view.waiting} />
        {t.onPages ? (
          <p>
            <Link href={opportunityPath(token, t.id)} prefetch={false} className={quiet}>
              Open the opportunity<span className="sr-only">: {t.title}</span>
            </Link>
          </p>
        ) : null}
      </div>
    </details>
  );
}

/** What waits for the person's answer, open, above everything else on Today. */
export function WaitingMessages({ rows, unread = false }: { rows: readonly MeTalkRow[]; /** They could not be read. Said, so that silence is never taken for "nothing waits". */ unread?: boolean }) {
  if (unread) return <p className="border-t border-orbit-rule py-4 text-[15px] text-orbit-amber">Your messages could not be read just now, so one may be waiting. Reload the page to try again.</p>;
  const waiting = rows.filter((r) => r.waiting);
  if (!waiting.length) return null;
  return (
    <section aria-labelledby="me-messages" className="pb-8">
      <h2 id="me-messages" className={cn(overline, "pb-2 text-orbit-mint")}>
        {waiting.length === 1 ? "A message for you" : `${waiting.length} messages for you`}
      </h2>
      <div className="border-b border-orbit-rule">
        {waiting.map((t, i) => (
          <Row key={t.id} t={t} open={i === 0} />
        ))}
      </div>
    </section>
  );
}

/** The conversations that wait for nobody here, folded. The only place for one whose notice has left the person's pages. */
export function EarlierMessages({ rows }: { rows: readonly MeTalkRow[] }) {
  const earlier = rows.filter((r) => !r.waiting);
  if (!earlier.length) return null;
  return (
    <section aria-labelledby="me-messages-earlier" className="pt-12">
      <h2 id="me-messages-earlier" className="flex items-baseline gap-3 font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
        Messages
        <span className="font-orbit-mono text-[12px] tracking-normal text-orbit-muted">{earlier.length}</span>
      </h2>
      <p className="pb-4 pt-1 text-[14px] text-orbit-muted">Nothing here waits for you. {EMAIL}</p>
      <div className="border-b border-orbit-rule">
        {earlier.map((t) => (
          <Row key={t.id} t={t} open={false} />
        ))}
      </div>
    </section>
  );
}

/** Under the answer on an opportunity's page. */
export function OpportunityMessages({ id, title, talk }: { id: string; title: string; talk: MeTalk }) {
  const token = useMeKey();
  const looking = useLooking();
  if (looking && !talk.view.lines.length) return null;
  return (
    <section aria-labelledby="me-write" className="rounded-[12px] border border-orbit-line p-[clamp(18px,1.6vw,22px)]">
      <h2 id="me-write" className="mb-3 text-[17px] font-semibold text-orbit-ink">
        {talk.view.lines.length ? "Messages" : "Ask a question"}
      </h2>
      <Thread view={talk.view} className="mb-4" />
      <WriteBox person={token} opportunityId={id} title={title} to={talk.to} seen={`${talk.seen} ${EMAIL}`} waiting={talk.view.waiting} />
    </section>
  );
}
