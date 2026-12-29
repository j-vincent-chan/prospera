"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { addPersonNoteAction, logPersonCallAction, removePersonNoteAction, restorePersonNoteAction } from "@/app/actions/orbit-people-actions";
import { button, field, fold, foldSummary, lines, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { PersonPhotoControl } from "@/components/orbit/people/person-photo";
import { RingCanvas } from "@/components/orbit/people/ring-canvas";
import { RingMini, TONE_FILL } from "@/components/orbit/people/ring-mini";
import { TierMark } from "@/components/orbit/tier-mark";
import { WriteComposer, type WriteRequest } from "@/components/orbit/write/composer";
import { ORBIT_LABELS, ORBIT_ROOT, withCommunity } from "@/lib/orbit/paths";
import type { OpenRow, PersonPage } from "@/lib/orbit/people/model";
import { miniRing, RING_CAPTION, THEME_SOURCE } from "@/lib/orbit/ring";
import type { OrbitState } from "@/lib/orbit/state";
import { cn } from "@/lib/utils/cn";

/** A conversation where the next move is the office's. The word says so too, so the color is not the only sign. */
const NEEDS_OFFICE: ReadonlySet<OrbitState> = new Set<OrbitState>(["question", "interested", "address_failed"]);

const h2 = "font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink";
/** A notice's title inside a fold. On a phone it is a full-size target. */
const foldLink = "flex-[1_1_320px] font-semibold text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4 max-[900px]:flex max-[900px]:min-h-[44px] max-[900px]:items-center";
/** The note is about the person in general, not about a call on one notice. */
const GENERAL = "general";

/** Where the list of themes sits, so the picture can point at it. */
const THEMES_ID = "orbit-person-themes";

/**
 * The ring (spec section 8).
 *
 * The picture is drawn in the browser. Everything it says is also on the
 * page as text, sent from the server (`RingThemes`): each part's name, its
 * papers, its years and how many the person led. So the page reads the same
 * with the canvas turned off, and for a reader who cannot see it.
 *
 * Someone with too few indexed papers gets sentences and no circle.
 */
function RingPicture({ page }: { page: PersonPage }) {
  const { ring, label, words } = page.ring;
  if (!ring.drawable) {
    return (
      <section aria-label="Research record" className="flex flex-col gap-2 self-start border-l-2 border-orbit-line py-1 pl-5">
        <p className={cn(overline, "text-orbit-muted")}>Research record</p>
        {words.map((w) => (
          <p key={w} className="text-[15px] leading-relaxed text-orbit-text">
            {w}
          </p>
        ))}
      </section>
    );
  }
  return (
    <figure className="flex flex-col gap-3">
      <div className="mx-auto w-full max-w-[520px]">
        <RingCanvas ring={ring} label={label} describedBy={THEMES_ID} />
      </div>
      <figcaption className="mx-auto max-w-[460px] text-center text-[13px] text-orbit-muted">{RING_CAPTION}</figcaption>
    </figure>
  );
}

/** The ring in words: one line for each part, and what was left out of the picture. */
function RingThemes({ page }: { page: PersonPage }) {
  const { lines: parts, omissions, mini } = page.ring;
  return (
    <section id={THEMES_ID} aria-labelledby={`${THEMES_ID}-heading`} className="flex max-w-[640px] flex-col gap-2">
      <div className="flex items-center gap-3">
        {mini ? <RingMini mini={mini} /> : null}
        <h2 id={`${THEMES_ID}-heading`} className={cn(overline, "text-orbit-muted")}>
          Themes, {THEME_SOURCE}
        </h2>
      </div>
      <ul className="flex flex-col border-b border-orbit-rule">
        {parts.map((p) => (
          <li key={p.name} className="flex items-baseline gap-3 border-t border-orbit-rule py-2 text-[14px]">
            <span aria-hidden="true" className={cn("size-2 flex-none translate-y-[-1px] rounded-[2px]", TONE_FILL[p.tone] ?? TONE_FILL[4])} />
            <span>
              <b className="font-semibold text-orbit-ink">{p.name}</b>
              <span className="block text-[13px] text-orbit-muted">{p.line}</span>
            </span>
          </li>
        ))}
      </ul>
      {omissions.map((o) => (
        <p key={o} className="text-[13px] text-orbit-muted">
          {o}
        </p>
      ))}
    </section>
  );
}

function OpenLine({ row, firstName, pending, onWrite }: { row: OpenRow; firstName: string; pending: boolean; onWrite: (row: OpenRow) => void }) {
  return (
    <li className="flex flex-wrap items-start gap-x-6 gap-y-2 border-t border-orbit-rule py-4">
      <div className="flex min-w-0 flex-[999_1_340px] flex-col gap-1">
        <Link href={row.href} className="inline-flex min-h-[28px] items-center text-[16px] font-semibold text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4 max-[900px]:min-h-[44px]">
          {row.title}
        </Link>
        {row.why ? <p className="text-[14px] text-orbit-text">{row.why}</p> : null}
      </div>
      <div className="flex flex-[0_1_300px] flex-col gap-1 max-[900px]:flex-[1_1_100%]">
        <TierMark tier={row.tier} />
        <span className={cn("text-[13px]", row.short ? "text-orbit-amber" : "text-orbit-muted")}>
          {row.date}
          {row.short ? <span className="sr-only"> (less than the usual run-up)</span> : null}
        </span>
      </div>
      <div className="flex flex-[0_0_190px] flex-col items-start gap-1.5 max-[900px]:flex-[1_1_100%] max-[900px]:flex-row max-[900px]:flex-wrap max-[900px]:items-center max-[900px]:gap-x-4">
        <span className={cn(overline, NEEDS_OFFICE.has(row.state) ? "text-orbit-amber" : "text-orbit-muted")}>{row.stateWord}</span>
        {row.write ? (
          <button type="button" className={row.write.primary ? primary : button} disabled={pending} onClick={() => onWrite(row)}>
            {row.write.mode === "nudge" ? `${row.write.label} ${firstName}` : `${row.write.label} to ${firstName}`}
            <span className="sr-only"> about {row.title}</span>
          </button>
        ) : null}
        <Link href={row.evidenceHref} className={cn(quiet, "-ml-1")}>
          Evidence<span className="sr-only"> for {row.title}</span>
        </Link>
      </div>
    </li>
  );
}

/** The way back, the header and the ring: everything above "Open for them". */
function PersonTop({ page, community, mini72 }: { page: PersonPage; community: string | null; mini72: ReturnType<typeof miniRing> }) {
  return (
    <>
      <p className="pt-[clamp(14px,2vw,26px)]">
        <Link href={withCommunity(`${ORBIT_ROOT}/people`, community)} className={quiet}>
          <span aria-hidden="true">←</span> {ORBIT_LABELS.people}
        </Link>
      </p>

      {/* On a wide screen the ring stands beside the header and its themes. On a phone they follow in order: header, ring, themes. */}
      <div className="grid gap-x-[clamp(28px,5vw,84px)] gap-y-8 pb-2 pt-2 min-[901px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[901px]:grid-rows-[auto_1fr]">
        <div className="flex flex-col gap-4 min-[901px]:col-start-1 min-[901px]:row-start-1">
          <PersonPhotoControl id={page.id} name={page.name} photo={page.photo} mini={mini72} />
          <p className={cn(overline, "text-orbit-blue")}>{page.overline}</p>
          <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">{page.heading}</h1>
          {page.works ? (
            <p className="max-w-[640px] font-orbit-serif text-orbit-lead text-orbit-text">
              <span className={cn(overline, "block pb-1.5 text-orbit-muted")}>Works on, from the directory</span>
              {page.works}
            </p>
          ) : (
            <p className="max-w-[640px] text-[15px] text-orbit-muted">What {page.firstName} works on is not on file in the directory.</p>
          )}
          {page.meta.length ? <p className="text-[14px] text-orbit-muted">{page.meta.join(" · ")}</p> : null}
          {page.doNotContact ? (
            <p className="max-w-[640px] border-l-2 border-orbit-amber py-1 pl-4 text-[14px] text-orbit-amber">
              Marked do not contact on the profile. Nothing can be written to {page.firstName} from here.
            </p>
          ) : null}
          {page.classicHref ? (
            <p>
              <Link href={page.classicHref} prefetch={false} className={quiet}>
                Open the classic profile
              </Link>
            </p>
          ) : null}
        </div>
        <div className="min-[901px]:col-start-2 min-[901px]:row-span-2 min-[901px]:row-start-1">
          <RingPicture page={page} />
        </div>
        {page.ring.ring.drawable ? (
          <div className="min-[901px]:col-start-1 min-[901px]:row-start-2">
            <RingThemes page={page} />
          </div>
        ) : null}
      </div>
    </>
  );
}

function PersonAwards({ page }: { page: PersonPage }) {
  return (
        <section aria-labelledby="orbit-person-awards" className="flex flex-col">
          <h2 id="orbit-person-awards" className={h2}>
            Awards on record
          </h2>
          {page.awards == null ? (
            <p className="pt-3 text-[15px] text-orbit-text">The award record could not be read just now.</p>
          ) : page.awards.rows.length ? (
            <>
              <ul className="mt-4 flex flex-col border-b border-orbit-rule">
                {page.awards.rows.map((a, i) => (
                  <li key={`${a.title}:${i}`} className="flex flex-col gap-0.5 border-t border-orbit-rule py-3">
                    <b className="text-[15px] font-semibold text-orbit-ink">{a.title}</b>
                    <span className="text-[13px] text-orbit-muted">{a.meta}</span>
                  </li>
                ))}
              </ul>
              {page.awards.more ? <p className="pt-2 text-[13px] text-orbit-muted">{page.awards.more}</p> : null}
            </>
          ) : (
            <p className="pt-3 text-[15px] text-orbit-text">No awards on record.</p>
          )}
        </section>
  );
}

/**
 * One person (spec section 7): who they are, the ring, what is open for
 * them, the history with this office, the awards on record and the office's
 * own notes.
 *
 * The server decides what is on the page and in what words (`buildPerson`).
 * This screen draws it and does two things of its own: it opens the composer
 * for a row whose next move is a message, and it saves a note.
 *
 * Nothing is sent from here. A person reads a message in the composer and
 * presses Send. A note is for this office only, and is never shown to the
 * investigator.
 */
export function PersonScreen({ page, community, part = "all" }: { page: PersonPage; /** The chosen community's slug, carried into the way back. */ community: string | null; /** "recommendations": only what is open for the person and their history with this office, for the tab of that name on the Atlas-style page. "history": the same without the list of open notices, which the redesigned profile draws itself. */ part?: "all" | "recommendations" | "history" }) {
  const whole = part === "all";
  /** The list of open notices is drawn here. */
  const listed = part !== "history";
  const router = useRouter();
  const { pending, write } = useOrbitWrite();
  const [composing, setComposing] = useState<WriteRequest | null>(null);
  const [note, setNote] = useState("");
  const [about, setAbout] = useState<string>(page.notes ? GENERAL : "");
  const noteId = useId();
  const aboutId = useId();
  // With no photo the round picture is the person's own ring, small.
  const mini72 = useMemo(() => miniRing(page.ring.ring, 72), [page.ring.ring]);

  // A call can be logged about any notice the person has a place on.
  const calls = page.open.rows.filter((r) => r.recipientId).map((r) => ({ id: r.recipientId!, title: r.title }));
  const canNote = page.notes != null || calls.length > 0;
  const chosen = about || (page.notes ? GENERAL : (calls[0]?.id ?? ""));

  const save = () => {
    const text = note.trim();
    if (!text || !chosen) return;
    if (chosen === GENERAL) {
      write(
        () => addPersonNoteAction({ investigatorId: page.id, body: text }),
        (res) => {
          setNote("");
          return { message: "Note added. Only this office can read it.", undo: () => write(() => removePersonNoteAction({ noteId: res.noteId }), () => ({ message: "Note removed." })) };
        },
      );
      return;
    }
    write(
      () => logPersonCallAction({ investigatorId: page.id, recipientId: chosen, note: text }),
      () => {
        setNote("");
        return { message: "Call logged. It is kept with the notice in Outreach." };
      },
    );
  };

  const remove = (id: string) =>
    write(
      () => removePersonNoteAction({ noteId: id }),
      () => ({ message: "Note removed.", undo: () => write(() => restorePersonNoteAction({ noteId: id }), () => ({ message: "Note brought back." })) }),
    );

  return (
    <div className="flex flex-col">
      {whole ? <PersonTop page={page} community={community} mini72={mini72} /> : null}

      <section aria-labelledby={listed ? "orbit-person-open" : undefined} aria-label={listed ? undefined : "Put away and ruled out"} className={whole ? "pt-[clamp(28px,4vw,56px)]" : "pt-2"}>
        {listed ? (
          <h2 id="orbit-person-open" className={h2}>
            {page.open.heading}
          </h2>
        ) : null}
        {listed && page.open.note ? <p className="max-w-[860px] pt-3 text-[15px] text-orbit-text">{page.open.note}</p> : null}
        {listed && page.open.rows.length ? (
          <ul className="mt-4 flex flex-col">
            {page.open.rows.map((row) => (
              <OpenLine key={row.opportunityId} row={row} firstName={page.firstName} pending={pending} onWrite={(r) => setComposing({ opportunityId: r.opportunityId, people: [page.id] })} />
            ))}
          </ul>
        ) : null}

        {listed && !page.open.rows.length ? <div aria-hidden="true" className="h-4" /> : null}
        {page.put.length ? (
          <details className={fold}>
            <summary className={foldSummary}>Snoozed, set aside or closed · {page.put.length}</summary>
            <ul className="flex flex-col pb-3">
              {page.put.map((p) => (
                <li key={p.href} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-orbit-rule py-2 text-[14px]">
                  <Link href={p.href} className={foldLink}>
                    {p.title}
                  </Link>
                  <span className="flex-[0_1_260px] text-orbit-text">{p.stateWord}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}

        {page.ruledOut.length ? (
          <details className={fold}>
            <summary className={foldSummary}>Ruled out · {page.ruledOut.length}</summary>
            <ul className="flex flex-col pb-3">
              {page.ruledOut.map((r) => (
                <li key={r.href} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-orbit-rule py-2 text-[14px]">
                  <Link href={r.href} className={foldLink}>
                    {r.title}
                  </Link>
                  <span className="flex-[1_1_360px] text-orbit-text">{r.reason}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {(listed && page.open.rows.length) || page.put.length || page.ruledOut.length ? <div aria-hidden="true" className="border-t border-orbit-rule" /> : null}
      </section>

      <div className="grid gap-x-[clamp(28px,5vw,84px)] gap-y-10 pt-[clamp(28px,4vw,56px)] min-[901px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section aria-labelledby="orbit-person-history" className="flex flex-col">
          <h2 id="orbit-person-history" className={h2}>
            History with this office
          </h2>
          {page.history == null ? (
            <p className="pt-3 text-[15px] text-orbit-text">The history could not be read just now.</p>
          ) : page.history.length ? (
            <ul className="mt-4 flex flex-col border-b border-orbit-rule">
              {page.history.map((h) => (
                <li key={h.key} className="flex flex-col gap-1 border-t border-orbit-rule py-3">
                  <span className={cn(overline, "text-orbit-muted")}>
                    {h.head} · {h.title}
                  </span>
                  {h.body ? <span className="text-[15px] text-orbit-text">{h.body}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="pt-3 text-[15px] text-orbit-text">No contact on record.</p>
          )}

          <h3 className="pt-7 text-[16px] font-semibold text-orbit-ink">Notes, for this office only</h3>
          {page.notes == null ? (
            <p className="max-w-[560px] pt-2 text-[14px] text-orbit-muted">Notes about a person are not set up yet. They need a database change that has not been applied (investigator_notes).</p>
          ) : page.notes.length ? (
            <ul className="mt-2 flex flex-col">
              {page.notes.map((n) => (
                <li key={n.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 border-t border-orbit-rule py-2.5">
                  <span className="flex min-w-0 flex-[1_1_300px] flex-col gap-0.5">
                    <span className="whitespace-pre-wrap text-[15px] text-orbit-text">{n.body}</span>
                    <span className="text-[13px] text-orbit-muted">
                      {n.by} · {n.on}
                    </span>
                  </span>
                  {n.mine ? (
                    <button type="button" className={quiet} disabled={pending} onClick={() => remove(n.id)}>
                      Remove<span className="sr-only"> the note from {n.on}</span>
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="pt-2 text-[14px] text-orbit-muted">No notes yet.</p>
          )}

          {canNote ? (
            <form
              className="flex flex-col gap-3 pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                save();
              }}
            >
              <label htmlFor={noteId} className="text-[14px] text-orbit-text">
                Private note, for this office only. {page.firstName} never sees it.
              </label>
              <textarea id={noteId} value={note} onChange={(e) => setNote(e.target.value)} maxLength={chosen === GENERAL ? 2000 : 1000} className={lines} />
              {calls.length ? (
                <>
                  <label htmlFor={aboutId} className="text-[14px] text-orbit-text">
                    What it is about
                  </label>
                  <select id={aboutId} value={chosen} onChange={(e) => setAbout(e.target.value)} className={field}>
                    {page.notes ? <option value={GENERAL}>{page.firstName} in general</option> : null}
                    {calls.map((c) => (
                      <option key={c.id} value={c.id}>
                        A call about {c.title} (kept with the notice in Outreach)
                      </option>
                    ))}
                  </select>
                </>
              ) : null}
              <div>
                <button type="submit" className={button} disabled={pending || !note.trim()}>
                  {chosen === GENERAL ? "Add note" : "Log the call"}
                </button>
              </div>
            </form>
          ) : null}
        </section>

        {whole ? <PersonAwards page={page} /> : null}
      </div>

      <WriteComposer
        request={composing}
        onClose={() => setComposing(null)}
        // The composer says what was sent and closes itself. The page is asked for again, so the row shows where the match now stands.
        onSent={() => router.refresh()}
      />
    </div>
  );
}
