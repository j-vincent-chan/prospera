"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useId, useState } from "react";
import { bringBackMatchAction, setAsideMatchAction, shortlistMatchAction } from "@/app/actions/orbit-match-actions";
import { loadRaiseDetailAction } from "@/app/actions/orbit-raise-actions";
import { button, fold, foldSummary, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { TierMark } from "@/components/orbit/tier-mark";
import { WriteComposer, type WriteRequest } from "@/components/orbit/write/composer";
import type { PersonPage } from "@/lib/orbit/people/model";
import { MADE_WORDS, dateLine, type LeftOut, type MadePart, type MadeView, type RaiseGroup, type RaiseRecord, type RaiseRow, type RaiseView, type RenewalRow } from "@/lib/orbit/people/raise";
import type { RaiseDetail } from "@/lib/orbit/people/raise-facts";
import type { OrbitState } from "@/lib/orbit/state";
import { REVIEW_REASONS } from "@/lib/review/reasons";
import { cn } from "@/lib/utils/cn";

/** A conversation where the next move is the office's. The word says so too, so the color is not the only sign. */
const NEEDS_OFFICE: ReadonlySet<OrbitState> = new Set<OrbitState>(["question", "interested", "address_failed"]);

/** The reasons a pair can be set aside for from here: the ones about this person and this notice. A reason about the whole notice, or about the person in general, is decided on its own page. */
const PAIR_REASONS = REVIEW_REASONS.filter((r) => r.scope === "pair").map((r) => ({ id: r.id, label: r.label }));

const h2 = "font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink";
const h3 = "text-[17px] font-semibold text-orbit-ink";
const titleLink = "inline-flex min-h-[28px] items-center text-[16px] font-semibold text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4 max-[900px]:min-h-[44px]";
const part = "flex flex-col gap-1.5";
/** The small label over each part of the evidence, at the smallest size the profile sets text in. */
export const partHead = "font-orbit-mono text-[13px] font-medium uppercase leading-[1.45] tracking-[0.05em] text-orbit-muted";
const chip = "inline-flex min-h-[44px] items-center rounded-[7px] border border-orbit-line px-3 text-[14px] font-[580] text-orbit-ink hover:bg-orbit-raised hover:text-orbit-ink disabled:cursor-not-allowed disabled:opacity-45";

/** The color of each part of the bar. The count and the name stand beside it in words, so the color is never the only sign. */
const PART_FILL: Record<MadePart, string> = {
  look: "bg-orbit-mint",
  aside: "bg-orbit-text",
  cannot_lead: "bg-orbit-red",
  rule: "bg-orbit-amber",
  reading: "bg-orbit-blue",
  not_open: "bg-orbit-muted",
  far: "bg-orbit-line",
};

/** Where the read of one notice's evidence stands. */
export type Loaded = { state: "loading" } | { state: "ready"; detail: RaiseDetail } | { state: "failed"; error: string };

/**
 * The evidence behind the notices of one person's list, read from the server
 * the first time each is asked for and kept while the screen is open. A
 * general NIH notice carries its own evidence and is never asked for.
 */
export function useRaiseDetails(investigatorId: string, firstName: string, community: string | null): { details: Record<string, Loaded>; ask: (row: RaiseRow) => void } {
  const [details, setDetails] = useState<Record<string, Loaded>>({});
  const ask = useCallback(
    (row: RaiseRow) => {
      if (row.general || details[row.opportunityId]?.state === "ready" || details[row.opportunityId]?.state === "loading") return;
      setDetails((d) => ({ ...d, [row.opportunityId]: { state: "loading" } }));
      loadRaiseDetailAction({ investigatorId, opportunityId: row.opportunityId, firstName, community })
        .then((res) => setDetails((d) => ({ ...d, [row.opportunityId]: res.ok ? { state: "ready", detail: res.detail } : { state: "failed", error: res.error } })))
        .catch(() => setDetails((d) => ({ ...d, [row.opportunityId]: { state: "failed", error: "The evidence could not be read just now." } })));
    },
    [details, investigatorId, firstName, community],
  );
  return { details, ask };
}

function Records({ records }: { records: readonly RaiseRecord[] }) {
  return (
    <ul className="flex flex-col gap-1">
      {records.map((r, i) => (
        <li key={`${r.title}:${i}`} className="text-[14px] text-orbit-text">
          <span className={cn(partHead, "mr-2")}>{r.kindWord}</span>
          {r.href ? (
            <a href={r.href} target="_blank" rel="noreferrer" className="text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4 max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center">
              {r.title}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : (
            r.title
          )}
          {r.meta ? <span className="text-orbit-muted"> · {r.meta}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * The evidence behind one notice of the list: what is missing, who else is
 * in range, what the notice insists on and the records the stored answer
 * cites. A general NIH notice carries its own; any other row's is read when
 * it is asked for. The opened row shows it, and so does the career line on
 * Overview when a notice is chosen, so the two say the same thing.
 */
export function RaiseEvidence({ row, loaded }: { row: RaiseRow; loaded: Loaded | undefined }) {
  const detail = loaded?.state === "ready" ? loaded.detail : null;
  const missing = detail?.missing.length ? detail.missing : row.gap ? [{ head: row.gap, text: null }] : [];
  const records = detail ? detail.records : (row.records ?? []);
  const waiting = !row.general && (!loaded || loaded.state === "loading");

  return (
    <>
      {waiting ? (
        <p role="status" className="text-[14px] text-orbit-muted">
          Reading the evidence…
        </p>
      ) : null}
      {loaded?.state === "failed" ? (
        <p role="status" className="text-[14px] text-orbit-text">
          {loaded.error} The full evidence is on the notice’s page.
        </p>
      ) : null}

      {!waiting && loaded?.state !== "failed" ? (
        <div className="grid gap-x-10 gap-y-5 min-[901px]:grid-cols-2">
          <div className={part}>
            <h4 className={partHead}>What is missing</h4>
            {missing.length ? (
              <ul className="flex flex-col gap-2">
                {missing.map((m) => (
                  <li key={m.head} className="text-[14px] text-orbit-text">
                    <span className="font-semibold text-orbit-ink">{m.head}</span>
                    {m.text ? <span> {m.text}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[14px] text-orbit-muted">The stored answer names nothing missing.</p>
            )}
            {row.short && detail?.nextDate ? <p className="text-[14px] text-orbit-text">{detail.nextDate}</p> : null}
          </div>

          {row.general ? null : (
            <div className={part}>
              <h4 className={partHead}>Who could help</h4>
              {detail?.helpers.length ? <p className="text-[13px] text-orbit-muted">Also in range for this notice. Prospera does not say that either fills what is missing.</p> : null}
              {detail?.helpers.length ? (
                <ul className="flex flex-col gap-1.5">
                  {detail.helpers.map((h) => (
                    <li key={h.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[14px] text-orbit-text">
                      <Link href={h.href} className="font-semibold text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4 max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center">
                        {h.name}
                      </Link>
                      <TierMark tier={h.tier} explain={false} />
                      {h.papers ? <span className="text-orbit-muted">{h.papers}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[14px] text-orbit-muted">{detail?.noHelpers}</p>
              )}
            </div>
          )}

          {detail?.insists.length ? (
            <div className={part}>
              <h4 className={partHead}>What the notice insists on</h4>
              <ul className="flex flex-col gap-1.5">
                {detail.insists.map((s) => (
                  <li key={s} className="text-[14px] text-orbit-text">
                    {s}
                  </li>
                ))}
              </ul>
              {detail.insistsMore ? <p className="text-[13px] text-orbit-muted">The notice lists more.</p> : null}
            </div>
          ) : null}

          <div className={part}>
            <h4 className={partHead}>The records this rests on</h4>
            {records.length ? <Records records={records} /> : <p className="text-[14px] text-orbit-muted">No record is cited for this reading.</p>}
          </div>
        </div>
      ) : null}
    </>
  );
}

/** What an opened row shows: the evidence, the way to the notice, and for a pair nobody has decided on, setting it aside. */
function Opened({ row, firstName, loaded, pending, onSetAside }: { row: RaiseRow; firstName: string; loaded: Loaded | undefined; pending: boolean; onSetAside: (row: RaiseRow, reason: { id: string; label: string }) => void }) {
  return (
    <div className="flex flex-col gap-5 border-l-2 border-orbit-line py-1 pl-5">
      <RaiseEvidence row={row} loaded={loaded} />

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <Link href={row.general ? row.href : row.evidenceHref} className={cn(quiet, "-ml-1")}>
          {row.general ? "Open the notice" : "Full evidence"}
          <span className="sr-only"> for {row.title}</span>
        </Link>
      </div>

      {row.undecided && !row.general ? (
        <div className="flex flex-col gap-2">
          <h4 className={partHead}>Not for {firstName}?</h4>
          <p className="text-[14px] text-orbit-text">Set it aside with a reason. It moves to the list below, and shows as set aside in Discover and Outreach too.</p>
          <div className="flex flex-wrap gap-2">
            {PAIR_REASONS.map((reason) => (
              <button key={reason.id} type="button" className={chip} disabled={pending} onClick={() => onSetAside(row, reason)}>
                {reason.label}
                <span className="sr-only">: set aside {row.title}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Row({ row, firstName, open, loaded, pending, tagGeneral, onToggle, onShortlist, onSetAside, onWrite }: { row: RaiseRow; firstName: string; open: boolean; loaded: Loaded | undefined; pending: boolean; /** Say on the row that it is a general NIH notice: the one list has no group heading to say it. */ tagGeneral: boolean; onToggle: (row: RaiseRow) => void; onShortlist: (row: RaiseRow) => void; onSetAside: (row: RaiseRow, reason: { id: string; label: string }) => void; onWrite: (row: RaiseRow) => void }) {
  const panelId = useId();
  return (
    <li data-notice={row.opportunityId} className="flex flex-col gap-3 border-t border-orbit-rule py-4">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-[999_1_340px] flex-col gap-1">
          {tagGeneral ? <span className={cn(overline, "text-orbit-muted")}>General NIH notice</span> : null}
          <Link href={row.href} className={titleLink}>
            {row.title}
          </Link>
          {row.why ? <p className="text-[14px] text-orbit-text">{row.why}</p> : null}
        </div>
        <div className="flex flex-[0_1_300px] flex-col gap-1 max-[900px]:flex-[1_1_100%]">
          <TierMark tier={row.tier} />
          <span className={cn("text-[13px]", row.short ? "text-orbit-amber" : "text-orbit-muted")}>
            {dateLine(row)}
            {row.short ? <span className="sr-only"> (fewer working days than an application of this size usually takes)</span> : null}
          </span>
        </div>
        <div className="flex flex-[0_0_190px] flex-col items-start gap-1.5 max-[900px]:flex-[1_1_100%] max-[900px]:flex-row max-[900px]:flex-wrap max-[900px]:items-center max-[900px]:gap-x-4">
          {row.stateWord && row.state !== "new" ? <span className={cn(overline, NEEDS_OFFICE.has(row.state) ? "text-orbit-amber" : "text-orbit-muted")}>{row.stateWord}</span> : null}
          {row.undecided && !row.general ? (
            <button type="button" className={primary} disabled={pending} onClick={() => onShortlist(row)}>
              Shortlist<span className="sr-only"> {firstName} for {row.title}</span>
            </button>
          ) : row.write ? (
            <button type="button" className={row.write.primary ? primary : button} disabled={pending} onClick={() => onWrite(row)}>
              {row.write.mode === "nudge" ? `${row.write.label} ${firstName}` : `${row.write.label} to ${firstName}`}
              <span className="sr-only"> about {row.title}</span>
            </button>
          ) : null}
          <button type="button" className={cn(quiet, "-ml-1")} aria-expanded={open} aria-controls={panelId} onClick={() => onToggle(row)}>
            {open ? "Hide evidence" : "Evidence"}
            <span className="sr-only"> for {row.title}</span>
          </button>
        </div>
      </div>
      <div id={panelId} hidden={!open}>
        {open ? <Opened row={row} firstName={firstName} loaded={loaded} pending={pending} onSetAside={onSetAside} /> : null}
      </div>
    </li>
  );
}

/** The first row under "Keep their research funded": from the award record and NIH's standard dates. It is not a match and is never shortlisted. */
function Renewal({ row }: { row: RenewalRow }) {
  return (
    <li data-renewal className="flex flex-wrap items-start gap-x-6 gap-y-2 border-t border-orbit-rule py-4">
      <div className="flex min-w-0 flex-[999_1_340px] flex-col gap-1">
        <span className={cn(overline, "text-orbit-gold")}>From the award record</span>
        <p className="text-[16px] font-semibold text-orbit-ink">{row.title}</p>
        <p className="text-[14px] text-orbit-text">
          {row.ends}
          {row.dates ? ` ${row.dates}` : ""}
        </p>
      </div>
      {row.general ? (
        <div className="flex flex-[0_1_300px] flex-col gap-1 max-[900px]:flex-[1_1_100%]">
          <TierMark tier={row.general.tier} />
          <Link href={row.general.href} className="text-[13px] text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4 max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center">
            {row.general.title}
          </Link>
        </div>
      ) : null}
    </li>
  );
}

function Group({ group, shown, children }: { group: RaiseGroup; shown: number; children: (rows: RaiseRow[]) => React.ReactNode }) {
  const [all, setAll] = useState(false);
  const id = useId();
  const rest = group.rows.length - shown;
  const rows = all ? group.rows : group.rows.slice(0, shown);
  return (
    <section aria-labelledby={id} data-group={group.key} className="flex flex-col pt-7">
      <h3 id={id} className={h3}>
        {group.heading}
        {group.rows.length ? <span className="pl-2 font-orbit-mono text-[13px] font-medium text-orbit-muted">{group.rows.length}</span> : null}
      </h3>
      {group.line ? <p className="max-w-[860px] pt-1.5 text-[14px] text-orbit-text">{group.line}</p> : null}
      <ul className="mt-3 flex flex-col border-b border-orbit-rule">
        {group.renewal ? <Renewal row={group.renewal} /> : null}
        {children(rows)}
      </ul>
      {rest > 0 ? (
        <div className="pt-1">
          <button type="button" className={cn(quiet, "-ml-1")} aria-expanded={all} onClick={() => setAll((v) => !v)}>
            {all ? "Show fewer" : `Show the other ${rest}`}
            <span className="sr-only"> under {group.heading}</span>
          </button>
        </div>
      ) : null}
    </section>
  );
}

/** How the list was made: one bar and one line of numbers, then the notices in range that were held back. */
function Made({ made, leftOut, more, firstName, leads }: { made: MadeView; leftOut: readonly LeftOut[]; more: number; firstName: string; /** The list above holds possible leads, which are counted as not close. */ leads: boolean }) {
  const id = useId();
  const listed = made.listed.length;
  return (
    <section aria-labelledby={id} data-made className="flex flex-col gap-3 pt-[clamp(28px,4vw,48px)]">
      <h3 id={id} className={h3}>
        How the list was made
      </h3>
      <p className="max-w-[860px] text-[14px] text-orbit-text">
        Prospera has read {made.read} {made.read === 1 ? "notice" : "notices"} against {firstName}’s record. Each is counted once below.
      </p>
      {made.read ? (
        <div aria-hidden="true" className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-[3px]">
          {made.parts
            .filter((p) => p.count > 0)
            .map((p) => (
              <span key={p.key} className={cn("min-w-[3px]", PART_FILL[p.key])} style={{ flexGrow: p.count, flexBasis: 0 }} />
            ))}
        </div>
      ) : null}
      <ul className="grid gap-x-8 gap-y-2 min-[701px]:grid-cols-2 min-[1100px]:grid-cols-3">
        {made.parts.map((p) => (
          <li key={p.key} data-part={p.key} className="flex items-baseline gap-2.5 text-[14px]">
            <span aria-hidden="true" className={cn("size-2 flex-none translate-y-[-1px] rounded-[2px]", PART_FILL[p.key])} />
            <span className="flex flex-col">
              <span className="text-orbit-ink">
                <b className="font-semibold">{p.count}</b> {p.label}
              </span>
              <span className="text-[13px] text-orbit-muted">{p.means}</span>
            </span>
          </li>
        ))}
      </ul>
      {listed ? (
        <details className={cn(fold, "mt-2 border-b")}>
          <summary className={foldSummary}>
            In range and held back · {listed}
          </summary>
          <ul className="flex flex-col pb-3">
            {leftOut.map((l) => (
              <li key={l.opportunityId} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-orbit-rule py-2.5 text-[14px]">
                <span className="flex min-w-0 flex-[1_1_320px] flex-col gap-0.5">
                  <Link href={l.href} className="font-semibold text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4 max-[900px]:flex max-[900px]:min-h-[44px] max-[900px]:items-center">
                    {l.title}
                  </Link>
                  <span className={cn(overline, "text-orbit-muted")}>{MADE_WORDS[l.part].label}</span>
                </span>
                <span className="flex-[1_1_360px] text-orbit-text">{l.line}</span>
              </li>
            ))}
          </ul>
          {more > 0 ? <p className="pb-3 text-[13px] text-orbit-muted">{more} more are not named here.</p> : null}
        </details>
      ) : null}
      <p className="max-w-[860px] text-[13px] text-orbit-muted">Notices that are not close to {firstName}’s science, or no longer open, are counted and not named. Anything this office set aside is in the list below.{leads ? " A possible lead in the list above is counted as not close." : ""}</p>
    </section>
  );
}

/**
 * What to raise with one person (profile spec sections 5 and 6): the open
 * notices in groups by need, each row with its evidence, and how the list
 * was made.
 *
 * The server decides the groups, the order and every word (`groupToRaise`,
 * `listMade`). This screen draws them and does four things of its own: it
 * switches between the groups and one list by date, opens a row and asks
 * the server for its evidence, records a decision through the same actions
 * the notice's own page uses, and opens the composer for a row whose next
 * move is a message.
 *
 * Nothing is sent from here. A decision made here is the one record every
 * other screen reads, and each has Undo.
 */
export function PersonRaise({ page, raise, made, leftOut, leftOutMore, community }: { page: PersonPage; raise: RaiseView; made: MadeView | null; leftOut: readonly LeftOut[]; leftOutMore: number; community: string | null }) {
  const router = useRouter();
  const { pending, write } = useOrbitWrite();
  const [order, setOrder] = useState<"need" | "soonest">("need");
  const [openId, setOpenId] = useState<string | null>(null);
  const { details, ask } = useRaiseDetails(page.id, page.firstName, community);
  const [composing, setComposing] = useState<WriteRequest | null>(null);
  const headingId = useId();
  const first = page.firstName;

  const toggle = useCallback(
    (row: RaiseRow) => {
      const opening = openId !== row.opportunityId;
      setOpenId(opening ? row.opportunityId : null);
      // A general notice carries its evidence. Any other row's is read once, the first time it is opened.
      if (opening) ask(row);
    },
    [openId, ask],
  );

  const pair = (row: RaiseRow) => ({ opportunityId: row.opportunityId, investigatorId: page.id });
  const back = (row: RaiseRow) => write(() => bringBackMatchAction(pair(row)), () => ({ message: `${row.title} is back under New for ${first}.` }));
  const shortlist = (row: RaiseRow) => write(() => shortlistMatchAction({ ...pair(row), label: row.label }), () => ({ message: `Shortlisted ${first} for ${row.title}. Nothing has been sent.`, undo: () => back(row) }));
  const setAside = (row: RaiseRow, reason: { id: string; label: string }) =>
    write(
      () => setAsideMatchAction({ ...pair(row), reason: reason.id, label: row.label }),
      () => {
        setOpenId(null);
        return { message: `Set aside for ${first}: ${reason.label.toLowerCase()}. It is listed under “Snoozed, set aside or closed”.`, undo: () => back(row) };
      },
    );

  const rowsOf = (rows: RaiseRow[], tagGeneral: boolean) =>
    rows.map((row) => (
      <Row key={row.opportunityId} row={row} firstName={first} open={openId === row.opportunityId} loaded={details[row.opportunityId]} pending={pending} tagGeneral={tagGeneral && row.general} onToggle={toggle} onShortlist={shortlist} onSetAside={setAside} onWrite={(r) => setComposing({ opportunityId: r.opportunityId, people: [page.id] })} />
    ));

  return (
    <div className="flex flex-col" data-raise>
      <section aria-labelledby={headingId} className="flex flex-col pt-2">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="flex flex-col gap-1.5">
            <h2 id={headingId} className={h2}>
              What to raise with {first}
            </h2>
            {raise.total ? (
              <p className="text-[14px] text-orbit-muted">
                {raise.total} open {raise.total === 1 ? "notice" : "notices"}, each listed once.
              </p>
            ) : null}
          </div>
          {raise.total > 1 ? (
            <div role="group" aria-label="Order of the list" className="flex gap-2">
              <button type="button" className={cn(chip, order === "need" ? "bg-orbit-raised" : "")} aria-pressed={order === "need"} onClick={() => setOrder("need")}>
                <span className={order === "need" ? "text-orbit-ink" : "text-orbit-muted"}>By need</span>
              </button>
              <button type="button" className={cn(chip, order === "soonest" ? "bg-orbit-raised" : "")} aria-pressed={order === "soonest"} onClick={() => setOrder("soonest")}>
                <span className={order === "soonest" ? "text-orbit-ink" : "text-orbit-muted"}>Soonest first</span>
              </button>
            </div>
          ) : null}
        </div>
        {page.open.note && !raise.total ? <p className="max-w-[860px] pt-3 text-[15px] text-orbit-text">{page.open.note}</p> : null}

        {order === "need" ? (
          raise.groups.map((group) => (
            <Group key={group.key} group={group} shown={raise.shown}>
              {(rows) => rowsOf(rows, false)}
            </Group>
          ))
        ) : (
          <ul data-order="soonest" className="mt-5 flex flex-col border-b border-orbit-rule">
            {rowsOf(raise.soonest, true)}
          </ul>
        )}
      </section>

      {made ? <Made made={made} leftOut={leftOut} more={leftOutMore} firstName={first} leads={raise.soonest.some((r) => r.tier === "possible_lead")} /> : null}

      <WriteComposer
        request={composing}
        onClose={() => setComposing(null)}
        // The composer says what was sent and closes itself. The page is asked for again, so the row shows where the match now stands.
        onSent={() => router.refresh()}
      />
    </div>
  );
}
