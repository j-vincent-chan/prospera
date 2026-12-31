"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BriefCadence } from "@/components/orbit/investigator/brief-cadence";
import { MePhoto } from "@/components/orbit/investigator/me-photo";
import { DirectionsPart, LearnedPart } from "@/components/orbit/investigator/research-parts";
import { WaitingPapers } from "@/components/orbit/investigator/waiting-papers";
import { button, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { CareerDrawing, CareerList, type CareerWords } from "@/components/orbit/people/career-drawing";
import { body, h2 as title, small as note } from "@/components/orbit/people/profile-parts";
import { PersonBackground, PersonDirection } from "@/components/orbit/people/profile-sections";
import { AGAINST_PARAM, opportunityFromOverview, paperRecord, RECORD_PARAM, type OverviewRecord } from "@/lib/orbit/investigator/me-overview";
import type { MeResearch } from "@/lib/orbit/investigator/me-research";
import { investigatorPath, isViewAs } from "@/lib/orbit/links/paths";
import type { PersonPhoto } from "@/lib/orbit/photos";
import { cn } from "@/lib/utils/cn";

/**
 * Overview in the Investigator view (owner's request, 2026-12-30). Its own
 * job, which no other section has: it connects the person's work over time
 * to their opportunities, and asks what only they can answer.
 *
 * In reading order: who they are and where the record is from; one thing
 * worth their attention, with one action; their work on one line of time,
 * read against an opportunity, with the same records as a list beside it;
 * then funding in a sentence, the question only they can answer, how the
 * work has changed (counted from dated records) and what they want to
 * explore next (theirs to write, private unless shared).
 *
 * Every record still lives in its own section, and each row here leads
 * there. The server decides every count and word (`buildMeOverview`).
 * Choosing an opportunity or a record writes nothing: it is kept in the
 * address alone, so coming back from an opportunity finds the page as it
 * was left.
 */
type Rec = NonNullable<MeResearch["record"]>;
export type OverviewStart = { against: string | null; rec: string | null };

const WORDS: CareerWords = { led: "You led it.", cited: "It connected you with the chosen opportunity.", gold: "A grant of your own that ends within a year" };
/** Where the page was when an opportunity was opened from it: read once on the way back, to put the page and the keyboard where they were. */
const RETURN_KEY = "prospera:overview-return";
const RETURN_MS = 30 * 60 * 1000;
/** How many opportunities are offered before "Show more". */
const OPPS_FIRST = 3;
const sub = "font-orbit-serif text-[19px] font-[500] leading-[1.3] tracking-[-0.01em] text-orbit-ink";
const eyebrow = cn(overline, "text-orbit-muted");
const ext = "text-orbit-blue underline decoration-orbit-blue/40 underline-offset-4 hover:decoration-orbit-blue";

const fromAddress = (): OverviewStart | null => {
  if (typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search);
  return { against: q.get(AGAINST_PARAM), rec: q.get(RECORD_PARAM) };
};
const reducedMotion = (): boolean => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The sign before a row: its number among the records behind the chosen opportunity, or a small shape for its kind, so the kind is never told by colour alone. */
function Badge({ n, kind }: { n: number | null; kind: OverviewRecord["kind"] }) {
  if (n != null)
    return (
      <span aria-hidden="true" className="mt-0.5 flex size-[24px] flex-none items-center justify-center rounded-full border border-orbit-ink font-orbit-mono text-[12px] font-semibold text-orbit-ink">
        {n}
      </span>
    );
  return (
    <span aria-hidden="true" className="mt-0.5 flex size-[24px] flex-none items-center justify-center">
      <span className={cn("block", kind === "Paper" ? "h-[5px] w-4 rounded-[1px] bg-orbit-text" : kind === "Grant" ? "h-3 w-4 rounded-[2px] bg-orbit-blue/60" : kind === "Shared program" ? "h-3 w-4 rounded-[2px] border border-orbit-line" : "h-3 w-4 rounded-[2px] border border-orbit-mint/60 bg-orbit-mint/10")} />
    </span>
  );
}

export function MeOverviewScreen({ token, page, record, fix, photo, ring, start }: { token: string; page: MeResearch; record: Rec; /** Their record can be corrected in its sections. */ fix: boolean; photo: PersonPhoto | null; /** The drawing of their themes, where there is no photo. */ ring: string | null; /** What the address chose when the page was asked for. */ start: OverviewStart }) {
  const looking = isViewAs(token);
  const { overview, career, papers } = record;
  const drawing = career.mode === "drawing" && career.axis != null;
  const root = useRef<HTMLDivElement>(null);
  const returned = useRef<{ against?: string; y?: number; at?: number } | null | undefined>(undefined);
  const router = useRouter();
  const refresh = () => router.refresh();

  // ---- What is chosen. Only an opportunity that is offered, and only a record the page holds.
  const paperOf = useMemo(() => new Map(papers.rows.map((p) => [`p:${p.pmid}`, p] as const)), [papers.rows]);
  const recordOf = useCallback(
    (key: string): OverviewRecord | null => {
      const paper = paperOf.get(key as `p:${string}`);
      return paper ? paperRecord(paper) : (overview.bars[key] ?? null);
    },
    [paperOf, overview.bars],
  );
  const valid = useCallback(
    (s: OverviewStart | null): OverviewStart => ({
      against: s?.against && overview.opps.some((o) => o.id === s.against) ? s.against : null,
      rec: s?.rec && recordOf(s.rec) ? s.rec : null,
    }),
    [overview.opps, recordOf],
  );
  const [chosen, setChosen] = useState<OverviewStart>(() => valid(start));
  const [settings, setSettings] = useState(false);
  // The first few are offered, and the rest on asking. One that is chosen is always among those shown.
  const [more, setMore] = useState(false);
  const allOpps = more || overview.opps.findIndex((o) => o.id === chosen.against) >= OPPS_FIRST;
  const [said, setSaid] = useState("");
  const opp = overview.opps.find((o) => o.id === chosen.against) ?? null;
  const lit = useMemo(() => (opp ? new Set(opp.keys) : null), [opp]);

  const choose = (next: OverviewStart, tell: string) => {
    setChosen(next);
    setSaid(tell);
    const url = new URL(window.location.href);
    for (const [key, value] of [[AGAINST_PARAM, next.against], [RECORD_PARAM, next.rec]] as const) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  };
  const focusOn = (key: string) => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-fk="${key}"]`)?.focus({ preventScroll: true }));
  const toSection = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    // Nothing moves where what was asked for is already on the screen.
    const box = el.getBoundingClientRect();
    if (box.top >= 0 && box.top < window.innerHeight * 0.45) return;
    const from = window.scrollY;
    el.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    // A browser that does not animate just now (a tab in the background) is taken there at once.
    window.setTimeout(() => {
      if (window.scrollY === from) el.scrollIntoView({ behavior: "auto", block: "start" });
    }, 500);
  };

  const pickOpp = (id: string) => {
    if (chosen.against === id) return clear(id);
    const o = overview.opps.find((x) => x.id === id)!;
    choose({ against: id, rec: null }, `Showing only the ${o.keys.length === 1 ? "one record" : `${o.keys.length} records`} behind “${o.title}”. Everything else is dimmed.`);
  };
  const clear = (back?: string) => {
    const was = back ?? chosen.against;
    choose({ against: null, rec: null }, "Selection cleared. Every record is shown again.");
    if (was) focusOn(`opp-${was}`);
  };
  const pickRec = (key: string) => {
    if (chosen.rec === key) return choose({ ...chosen, rec: null }, "");
    const r = recordOf(key);
    if (!r) return;
    choose({ ...chosen, rec: key }, `${r.kind}: ${r.title}. ${r.date}.${r.role ? ` ${r.role}.` : ""} ${r.source}.`);
  };

  // ---- Coming back to this page, the address holds what was chosen when it was left, and the page may have been kept from before that. So the address is read once the page is shown, and wins.
  // ---- Coming back from an opportunity opened here, the page and the keyboard also go back to where they were.
  useEffect(() => {
    const now = valid(fromAddress());
    if (now.against !== chosen.against || now.rec !== chosen.rec) setChosen(now);
    // Read once: the page can be shown twice over as it is set up, and the second time must not find it gone.
    if (returned.current === undefined) {
      returned.current = null;
      try {
        const raw = window.sessionStorage.getItem(RETURN_KEY);
        if (raw) returned.current = JSON.parse(raw);
        window.sessionStorage.removeItem(RETURN_KEY);
      } catch {
        returned.current = null;
      }
    }
    const left = returned.current;
    if (!left || !left.against || left.against !== now.against || typeof left.y !== "number" || Date.now() - (left.at ?? 0) > RETURN_MS) return;
    const y = left.y;
    // After the page has been laid out with what was chosen, and after the browser has put a new page at its top.
    const timer = window.setTimeout(() => {
      returned.current = null;
      window.scrollTo(0, y);
      root.current?.querySelector<HTMLElement>('[data-fk="open-opp"]')?.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(timer);
    // Once, when the page is first shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const leaving = (id: string) => {
    try {
      window.sessionStorage.setItem(RETURN_KEY, JSON.stringify({ against: id, y: window.scrollY, at: Date.now() }));
    } catch {
      // Without it the page opens at its top on the way back, and nothing else is lost.
    }
  };

  // ---- The list beside the drawing: the records behind the chosen opportunity, or what is current. A record chosen in the drawing that is in neither is read first.
  const base = opp ? opp.keys : overview.current;
  const keys = chosen.rec && !base.includes(chosen.rec) ? [chosen.rec, ...base] : base;
  const rows = keys.flatMap((key) => {
    const r = recordOf(key);
    return r ? [r] : [];
  });
  const at = chosen.rec ? rows.findIndex((r) => r.key === chosen.rec) : -1;
  const step = (by: 1 | -1) => {
    const next = rows[at + by];
    if (next) pickRec(next.key);
  };
  const themeOf = (key: string): string | null => paperOf.get(key as `p:${string}`)?.theme ?? null;

  const lead = overview.lead;
  const leadOpp = lead.action.do === "show" ? lead.action.id : null;
  const showing = leadOpp != null && chosen.against === leadOpp;
  const leadAct = () => {
    if (lead.action.do === "show") {
      if (!showing) pickOpp(lead.action.id);
      toSection("me-career");
    } else if (lead.action.do === "ask") {
      toSection("waiting-heading");
      requestAnimationFrame(() => document.getElementById("waiting-heading")?.focus({ preventScroll: true }));
    }
  };

  const name = (
    <>
      {page.name}
      {record.who.degrees ? <small className="pl-2.5 text-[0.58em] font-normal tracking-normal text-orbit-muted">{record.who.degrees}</small> : null}
    </>
  );
  const fixWhere: Array<[string, string]> = [["Research", investigatorPath(token, "research")], ["Grants", investigatorPath(token, "grants")], ["Trials", investigatorPath(token, "trials")]];
  const waitingShown = page.own.waiting.rows.length > 0;

  const changed = (narrow: boolean): ReactNode =>
    record.direction ? (
      <PersonDirection direction={record.direction} heading="How my work has changed" narrow={narrow} />
    ) : (
      <section aria-labelledby="me-changed" data-direction="none" className="flex flex-col gap-2">
        <h2 id="me-changed" className={title}>
          How my work has changed
        </h2>
        <p className={cn(body, "max-w-[60ch]")}>There are too few dated papers on file to compare the last few years with the years before. This fills in as your record does.</p>
      </section>
    );
  const explore = <DirectionsPart token={token} page={page.own} after={refresh} className="min-w-0" title={title} />;
  const fundingNote = (
    <section aria-labelledby="me-funding" data-funding-note={overview.funding.state} className="flex min-w-0 flex-col gap-3">
      <p className={eyebrow}>From your grants</p>
      <h2 id="me-funding" className={title}>
        {overview.funding.own}
      </h2>
      {overview.funding.shared ? <p className={body}>{overview.funding.shared}</p> : null}
      {overview.funding.bars.length ? (
        <ul aria-label="Grants still running, from today to the day each ends" className="flex flex-col gap-2 pt-1">
          {overview.funding.bars.map((b) => (
            <li key={b.key} data-funding-bar={b.kind} className="grid grid-cols-[minmax(96px,auto)_minmax(0,1fr)] items-center gap-x-3 text-[14px]">
              <span className="font-semibold text-orbit-ink">{b.label}</span>
              <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
                <span aria-hidden="true" className={cn("block h-3 flex-none rounded-[2px]", b.kind === "own" ? "bg-orbit-blue/60" : "border border-orbit-line")} style={{ width: `${(b.width * 50).toFixed(1)}%`, ...(b.kind === "shared" ? { backgroundImage: "repeating-linear-gradient(135deg, rgb(var(--orbit-line)) 0 2px, transparent 2px 6px)" } : {}) }} />
                <span className="whitespace-nowrap text-orbit-text">{b.ends}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className={note}>The full timeline, renewals and every award are in Grants.</p>
      <Link href={overview.funding.open.href} prefetch={false} data-fk="open-grant" className={cn(quiet, "self-start")}>
        {overview.funding.open.label} <span aria-hidden="true">→</span>
      </Link>
    </section>
  );

  return (
    <div ref={root} className="flex flex-col" data-record="ready" data-overview>
      {/* Who they are, and where the record is from. Compact: the page is about their work. */}
      <header className="flex flex-wrap items-center gap-x-5 gap-y-3 pb-1 pt-[clamp(16px,2vw,26px)]">
        {/* The photo is theirs to change with one press, as it has been (owner's request, 2026-12-30). */}
        <div data-header="overview" className="flex min-w-0 flex-[1_1_300px] items-center gap-x-4">
        <MePhoto token={token} photo={photo} ring={ring} size={56} edit={!looking} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h1 className="font-orbit-serif text-[clamp(23px,2.6vw,29px)] font-[450] leading-[1.2] tracking-[-0.015em] text-orbit-ink">{name}</h1>
          {record.who.roleLine || record.who.profileUrl ? (
            <p className="text-[14.5px] text-orbit-text">
              {record.who.roleLine}
              {record.who.roleLine && record.who.profileUrl ? " · " : null}
              {record.who.profileUrl ? (
                <a href={record.who.profileUrl} target="_blank" rel="noopener noreferrer" className="text-orbit-blue hover:underline hover:underline-offset-4">
                  UCSF profile<span className="sr-only"> (opens in a new tab)</span>
                </a>
              ) : null}
            </p>
          ) : null}
        </div>
        </div>
        <p data-source className="max-w-[560px] flex-[1_1_420px] text-[13px] leading-[1.45] text-orbit-muted min-[901px]:text-right">
          From Atlas, the research record {page.office} also sees: papers from PubMed, grants from NIH RePORTER, studies from ClinicalTrials.gov.{page.asOf ? ` Updated ${page.asOf}.` : ""}
        </p>
        <button type="button" aria-expanded={settings} aria-controls="me-settings" data-fk="settings" onClick={() => setSettings((v) => !v)} className={cn(button, "text-[14px]")}>
          {looking ? "Profile" : "Profile and settings"}
        </button>
      </header>

      {settings ? (
        <section id="me-settings" aria-label={looking ? "Profile" : "Profile and settings"} data-settings className="mt-4 grid gap-x-12 gap-y-9 rounded-[12px] border border-orbit-line bg-orbit-raised/40 p-[clamp(16px,2.4vw,28px)] min-[1001px]:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-5">
            {record.who.brief ? (
              <div data-brief className="flex flex-col gap-1">
                <h2 className={sub}>About your work</h2>
                <p className={cn(body, "max-w-[70ch]")}>{record.who.brief.text}</p>
                <p className={note}>{record.who.brief.from}</p>
              </div>
            ) : null}
            <PersonBackground research={{ summary: record.background }} />
          </div>
          <div className="flex min-w-0 flex-col gap-9">
            <div className="flex flex-col gap-1.5">
              <h2 className={sub}>Photo</h2>
              <p className={cn(body, "max-w-[52ch]")}>{looking ? "Only they can change their photo." : `Select the photo beside your name to change it. ${page.office} sees the same photo.`}</p>
            </div>
            <BriefCadence token={token} cadence={page.own.cadence} office={page.own.office} title={sub} />
            {/* Learned from private answers, so it is left out where someone else is looking. */}
            {looking ? null : <LearnedPart token={token} page={page.own} after={refresh} className="min-w-0" title={sub} />}
          </div>
        </section>
      ) : null}

      {/* One thing worth their attention, and one action. */}
      <section aria-labelledby="me-lead" data-lead={lead.rule} className="flex max-w-[1010px] flex-col gap-2.5 pb-[clamp(18px,2vw,24px)] pt-[clamp(16px,1.8vw,22px)]">
        <p className={cn(overline, "text-orbit-muted")}>{lead.eyebrow}</p>
        <h2 id="me-lead" className="text-balance font-orbit-serif text-[clamp(25px,2vw+8px,36px)] font-normal leading-[1.14] tracking-[-0.02em] text-orbit-ink">
          {lead.text}
        </h2>
        {lead.sub ? <p className="max-w-[76ch] text-pretty text-[16px] leading-[1.5] text-orbit-text">{lead.sub}</p> : null}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1.5">
          {lead.action.do === "open" ? (
            <Link href={lead.action.href} prefetch={false} data-fk="lead-act" className={primary}>
              {lead.action.label}
            </Link>
          ) : (
            <button type="button" data-fk="lead-act" aria-pressed={lead.action.do === "show" ? showing : undefined} onClick={leadAct} className={primary}>
              {showing ? <span aria-hidden="true">✓</span> : null}
              {showing ? (opp && opp.keys.length === 1 ? "Showing the record" : `Showing the ${opp?.keys.length ?? ""} records`) : lead.action.label}
            </button>
          )}
          {lead.second ? (
            <Link href={lead.second.href} prefetch={false} data-fk="lead-2" onClick={leadOpp ? () => leaving(leadOpp) : undefined} className={quiet}>
              {lead.second.label} <span aria-hidden="true">→</span>
            </Link>
          ) : null}
        </div>
      </section>

      {/* Their work on one line of time, read against an opportunity. */}
      <section aria-labelledby="me-career" data-career={career.mode} data-lit={opp?.id} className="flex scroll-mt-4 flex-col gap-4 border-t border-orbit-line pt-[clamp(18px,2.2vw,26px)]">
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <h2 id="me-career" className="font-orbit-serif text-[25px] font-[500] leading-[1.25] tracking-[-0.012em] text-orbit-ink">
            Your work over time
          </h2>
          <p className="text-[14px] text-orbit-muted">{drawing ? (overview.opps.length ? "Choose an opportunity to light up the records that connected you with it, or select any mark to see what it is." : "Papers, grants and studies on one line of time. Select any mark to see what it is.") : career.sentence}</p>
        </div>

        {drawing ? (
          <div className="grid gap-x-12 gap-y-8 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
            <div className="flex min-w-0 flex-col gap-3">
              {overview.opps.length ? (
                <div role="group" aria-label="Show the records behind an open opportunity" className="flex flex-col gap-2.5">
                  <ul className="flex flex-wrap gap-2.5">
                    {(allOpps ? overview.opps : overview.opps.slice(0, OPPS_FIRST)).map((o) => {
                      const on = o.id === chosen.against;
                      return (
                        <li key={o.id} className="flex min-w-0 flex-[1_1_260px] min-[701px]:max-w-[420px]">
                          <button type="button" aria-pressed={on} data-opp={o.id} data-fk={`opp-${o.id}`} onClick={() => pickOpp(o.id)} title={o.title} className={cn("flex min-h-[44px] w-full flex-col items-start gap-0.5 rounded-[10px] border px-4 py-2.5 text-left", on ? "border-orbit-ink bg-orbit-raised shadow-[inset_0_0_0_1px_rgb(var(--orbit-ink))]" : "border-orbit-line hover:bg-orbit-raised")}>
                            <span className="line-clamp-1 font-orbit-serif text-[17.5px] leading-[1.3] text-orbit-ink">{o.title}</span>
                            <span className="line-clamp-1 text-[13.5px] text-orbit-text">{o.meta}</span>
                            <span className="text-[13.5px] font-semibold text-orbit-ink">
                              {on ? <span aria-hidden="true">✓ </span> : null}
                              {on ? `Showing ${o.hint}` : o.hint}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {overview.opps.length > OPPS_FIRST && !allOpps ? (
                    <button type="button" data-more-opps onClick={() => setMore(true)} className={cn(quiet, "self-start")}>
                      {`Show ${overview.opps.length - OPPS_FIRST} more`}
                    </button>
                  ) : null}
                </div>
              ) : (
                <p data-no-opps className="max-w-[80ch] text-[14px] text-orbit-text">
                  No open opportunity is connected with your records right now. When one is, you can choose it here to see which papers, grants and studies stand behind it.
                </p>
              )}

              {opp ? (
                <div data-selection className="flex flex-wrap items-center gap-x-5 gap-y-0.5 rounded-[12px] border border-orbit-line bg-orbit-raised/50 px-4 py-2">
                  <p className="flex-[999_1_320px] py-1.5 text-[15px] text-orbit-text">
                    Showing only the <strong className="font-semibold text-orbit-ink">{opp.keys.length === 1 ? "one record" : `${opp.keys.length} records`}</strong> that connected you with “{opp.title}”. Everything else is dimmed.
                  </p>
                  <Link href={opportunityFromOverview(token, opp.id, chosen.rec)} prefetch={false} data-fk="open-opp" onClick={() => leaving(opp.id)} className={quiet}>
                    Open the opportunity <span aria-hidden="true">→</span>
                  </Link>
                  <button type="button" data-fk="clear" onClick={() => clear()} className={cn(button, "text-[14px]")}>
                    Clear selection
                  </button>
                </div>
              ) : null}

              <CareerDrawing career={career} papers={papers} lit={lit} said={null} words={WORDS} picked={chosen.rec} onPick={pickRec} hint="Select a dash or a bar to see what it is. Arrow keys move between them." />

              {[...career.notes, ...overview.gaps].map((n) => (
                <p key={n} data-career-note className={note}>
                  {n}
                </p>
              ))}
            </div>

            <aside aria-labelledby="me-records" data-records={opp ? "cited" : "current"} className="flex min-w-0 flex-col">
              <h3 id="me-records" className={cn(overline, "text-orbit-text")}>
                {opp ? "Behind this opportunity" : "Current and recent"}
              </h3>
              <p className="pt-1 text-[13.5px] text-orbit-muted">{opp ? "Found by PubMed, NIH or registry number when the match was made. Select one to see what it is." : "What is running now, and the newest papers you led. Select one to find it in the drawing."}</p>
              <ol className="mt-2.5 border-t border-orbit-rule">
                {rows.map((r) => {
                  const open = r.key === chosen.rec;
                  const n = opp ? opp.keys.indexOf(r.key) : -1;
                  const theme = themeOf(r.key);
                  return (
                    <li key={r.key} data-row={r.key} className="border-b border-orbit-rule">
                      <button type="button" aria-expanded={open} data-fk={`row-${r.key}`} onClick={() => pickRec(r.key)} className={cn("flex min-h-[52px] w-full items-start gap-3 px-1 py-2.5 text-left hover:bg-orbit-raised", open ? "bg-orbit-raised/60" : "")}>
                        <Badge n={n >= 0 ? n + 1 : null} kind={r.kind} />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="text-[13px] text-orbit-muted">{[r.kind, theme].filter(Boolean).join(" · ")}</span>
                          <span className="text-[15.5px] leading-[1.35] text-orbit-ink">{r.title}</span>
                        </span>
                        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={cn("mt-1.5 flex-none text-orbit-muted motion-safe:transition-transform", open ? "rotate-180" : "")}>
                          <path d="M3 5l4 4 4-4" />
                        </svg>
                      </button>
                      {open ? (
                        <div data-row-detail className="flex flex-col gap-2 pb-3.5 pl-[40px] pr-1">
                          <dl className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-3 gap-y-1 text-[14px]">
                            <dt className="text-orbit-muted">Date</dt>
                            <dd className="text-orbit-text">{r.date}</dd>
                            <dt className="text-orbit-muted">Your part</dt>
                            <dd className="text-orbit-text">{r.role ?? "Not on record"}</dd>
                            <dt className="text-orbit-muted">Source</dt>
                            <dd className="text-orbit-text">
                              {r.href ? (
                                <a href={r.href} target="_blank" rel="noopener noreferrer" className={ext}>
                                  {r.source}
                                  <span className="sr-only"> (opens in a new tab)</span>
                                </a>
                              ) : (
                                r.source
                              )}
                            </dd>
                          </dl>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
                            <Link href={`${investigatorPath(token, r.tab)}${r.anchor ? `#${r.anchor}` : ""}`} prefetch={false} data-fk={`where-${r.key}`} className={cn(quiet, "mr-auto px-0")}>
                              <span>
                                {r.where} <span aria-hidden="true">→</span>
                              </span>
                            </Link>
                            {rows.length > 1 ? (
                              <span className="inline-flex items-center gap-2 text-[13px] text-orbit-text">
                                <button type="button" aria-label="Previous record" disabled={at <= 0} onClick={() => step(-1)} className={cn(button, "w-[44px] px-0")}>
                                  ‹
                                </button>
                                <span>{`${at + 1} of ${rows.length}`}</span>
                                <button type="button" aria-label="Next record" disabled={at >= rows.length - 1} onClick={() => step(1)} className={cn(button, "w-[44px] px-0")}>
                                  ›
                                </button>
                              </span>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
              {!rows.length ? <p className="pt-3 text-[14px] text-orbit-muted">Nothing to list yet.</p> : null}
            </aside>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {career.list.items.length ? <CareerList list={career.list} alone rest="under Research" /> : null}
            {[...career.notes, ...overview.gaps].map((n) => (
              <p key={n} data-career-note className={note}>
                {n}
              </p>
            ))}
          </div>
        )}
        <p role="status" aria-live="polite" data-said className="sr-only">
          {said}
        </p>
      </section>

      {/* Funding in a sentence, and the question only they can answer. */}
      <div className="mt-[clamp(28px,3.6vw,44px)] grid gap-x-14 gap-y-10 border-t border-orbit-rule pt-[clamp(22px,3vw,36px)] min-[1001px]:grid-cols-2">
        {fundingNote}
        {waitingShown ? (
          <div className="flex min-w-0 flex-col gap-3">
            <p className={eyebrow}>Only you can answer</p>
            <WaitingPapers token={token} list={page.own.waiting} office={page.office} fromAtlas className="" title={title} />
          </div>
        ) : (
          explore
        )}
      </div>

      {/* What the dated records show, apart from what they say they want next. */}
      {waitingShown ? (
        <div className="mt-[clamp(28px,3.6vw,44px)] grid gap-x-14 gap-y-10 border-t border-orbit-rule pt-[clamp(22px,3vw,36px)] min-[1001px]:grid-cols-2">
          <div className="min-w-0">{changed(true)}</div>
          {explore}
        </div>
      ) : (
        <div className="mt-[clamp(28px,3.6vw,44px)] border-t border-orbit-rule pt-[clamp(22px,3vw,36px)]">{changed(false)}</div>
      )}

      <p data-record-note className={cn(note, "mt-[clamp(28px,3.6vw,44px)] max-w-[100ch] border-t border-orbit-rule pt-4")}>
        Papers are counted only where it has been checked that they are yours. {page.office} sees the same record.{" "}
        {fix ? (
          <span data-fix-where>
            If something is wrong, fix it where it is listed:{" "}
            {fixWhere.map(([word, href], i) => (
              <span key={href}>
                {i ? (i === fixWhere.length - 1 ? " or " : ", ") : null}
                <Link href={href} prefetch={false} className="text-orbit-blue underline underline-offset-4">
                  {word}
                </Link>
              </span>
            ))}
            .
          </span>
        ) : (
          <>If something is wrong, tell {page.office}.</>
        )}
      </p>
    </div>
  );
}
