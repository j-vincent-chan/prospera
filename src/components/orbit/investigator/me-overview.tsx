"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BriefCadence } from "@/components/orbit/investigator/brief-cadence";
import { MePhoto } from "@/components/orbit/investigator/me-photo";
import { eyebrow, fine, head, OverviewInterests, OverviewQuestion, para, pillMain, pillQuiet, textLink } from "@/components/orbit/investigator/overview-parts";
import { OverviewTimeline, SHAPE, type TimelineUnsure } from "@/components/orbit/investigator/overview-timeline";
import { LearnedPart } from "@/components/orbit/investigator/research-parts";
import { body, small as note } from "@/components/orbit/people/profile-parts";
import { PersonBackground } from "@/components/orbit/people/profile-sections";
import type { Rgb } from "@/lib/orbit/atlas/geometry";
import { AGAINST_PARAM, evidenceFromOverview, opportunityFromOverview, paperRecord, RECORD_PARAM, type OverviewRecord } from "@/lib/orbit/investigator/me-overview";
import type { MeResearch } from "@/lib/orbit/investigator/me-research";
import { MARK_SHAPES } from "@/lib/orbit/investigator/overview-timeline";
import { investigatorPath, isViewAs } from "@/lib/orbit/links/paths";
import type { PersonPhoto } from "@/lib/orbit/photos";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * Overview in the Investigator view (owner's design, 2026-12-30). Its own
 * job, which no other section has: it connects the person's work over time
 * to their opportunities, and asks what only they can answer.
 *
 * In reading order: who they are and where the record is from; one thing
 * worth their attention, with one action; their work on one line of time,
 * read against an opportunity, with the same records as a list beside it;
 * then funding in a sentence beside the question only they can answer; then
 * how the work has changed (counted from dated records) beside what they
 * want to explore next (theirs to write, private unless shared).
 *
 * Every record still lives in its own section, and each row here leads
 * there. The server decides every count and word (`buildMeOverview`).
 * Choosing an opportunity or a record writes nothing: it is kept in the
 * address alone, so coming back from an opportunity finds the page as it
 * was left.
 */
type Rec = NonNullable<MeResearch["record"]>;
export type OverviewStart = { against: string | null; rec: string | null };

/** Where the page was when an opportunity was opened from it: read once on the way back, to put the page and the keyboard where they were. */
const RETURN_KEY = "prospera:overview-return";
const RETURN_MS = 30 * 60 * 1000;
/** How many opportunities are offered before "Show more". */
const OPPS_FIRST = 2;
const sub = "font-orbit-serif text-[19px] font-[500] leading-[1.3] tracking-[-0.01em] text-orbit-ink";
const ext = "text-orbit-ink underline decoration-orbit-muted/70 underline-offset-4 hover:text-orbit-ink hover:decoration-orbit-ink";
const col = "min-w-0 flex-[1_1_420px] border-t border-orbit-line pb-[30px] pt-[26px]";
const HATCH = "repeating-linear-gradient(135deg, rgb(var(--orbit-ground)) 0 2px, transparent 2px 6px)";
const rgbOf = (rgb: Rgb | null): string => (rgb ? `rgb(${rgb.join(",")})` : "rgb(var(--orbit-muted))");

const fromAddress = (): OverviewStart | null => {
  if (typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search);
  return { against: q.get(AGAINST_PARAM), rec: q.get(RECORD_PARAM) };
};
const reducedMotion = (): boolean => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The sign before a row: its number among the records behind the chosen opportunity, or the mark it has in the drawing, so the kind is never told by colour alone. */
function Badge({ n, kind, theme, tint }: { n: number | null; kind: OverviewRecord["kind"]; /** A paper's theme: its shape and colour in the drawing. */ theme: { shape: string; color: string } | null; /** A grant of their own: the colour of its theme, where it has one. */ tint: string | null }) {
  if (n != null)
    return (
      <span aria-hidden="true" className="block size-[22px] rounded-full bg-orbit-ink text-center text-[12.5px] font-bold leading-[22px] text-orbit-ground">
        {n}
      </span>
    );
  if (kind === "Paper") return <span aria-hidden="true" className={cn("ml-[7px] mt-[5px] block size-[10px]", theme?.shape ?? SHAPE[0])} style={{ background: theme?.color ?? "rgb(var(--orbit-muted))" }} />;
  if (kind === "Study") return <span aria-hidden="true" className="ml-[3px] mt-1.5 block h-[9px] w-[18px] rounded-full border-[1.5px] border-orbit-text" />;
  return <span aria-hidden="true" className={cn("ml-[3px] mt-[7px] block h-2 w-[18px] rounded-[2px]", kind === "Grant" ? "bg-orbit-text" : "bg-orbit-muted")} style={kind === "Shared program" ? { backgroundImage: HATCH } : tint ? { background: tint } : undefined} />;
}

export function MeOverviewScreen({ token, page, record, fix, photo, ring, start }: { token: string; page: MeResearch; record: Rec; /** Their record can be corrected in its sections. */ fix: boolean; photo: PersonPhoto | null; /** The drawing of their themes, where there is no photo. */ ring: string | null; /** What the address chose when the page was asked for. */ start: OverviewStart }) {
  const looking = isViewAs(token);
  const { overview, career, papers } = record;
  const drawing = career.axis != null;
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
    choose({ against: id, rec: null }, `Showing only the ${o.keys.length === 1 ? "one record" : `${o.keys.length} records`} Prospera cited for “${o.title}”. Everything else is dimmed.`);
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
    choose({ ...chosen, rec: key }, `${r.line}: ${r.title}. ${r.date}.${r.role ? ` ${r.role}.` : ""} ${r.source}.`);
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
  const themeLook = useMemo(() => new Map(career.legend.map((l, i) => [l.k, { shape: SHAPE[i % MARK_SHAPES]!, color: rgbOf(l.rgb) }] as const)), [career.legend]);
  const themeOf = (key: string) => {
    const p = paperOf.get(key as `p:${string}`);
    return p ? (themeLook.get(p.themeK) ?? null) : null;
  };
  // The bars written beside in the drawing: the grant of their own that ends first, and the shared program that does.
  // Each grant of their own in its theme's colour, by the bar's key and by the grant's.
  const tints = useMemo(() => {
    const out: Record<string, { color: string; name: string }> = {};
    for (const [key, t] of Object.entries(overview.grantThemes)) {
      const look = themeLook.get(t.k);
      if (look) out[`g:${key}`] = { color: look.color, name: t.name };
    }
    return out;
  }, [overview.grantThemes, themeLook]);
  const labels = useMemo(() => {
    const own = overview.funding.bars.find((b) => b.kind === "own");
    const shared = overview.funding.bars.find((b) => b.kind === "shared");
    return Object.fromEntries([own, shared].flatMap((b) => (b ? [[`g:${b.key}`, b.mark] as const] : [])));
  }, [overview.funding.bars]);
  const unsure = useMemo<TimelineUnsure[]>(() => (looking ? [] : page.own.waiting.rows.flatMap((w) => (w.year != null ? [{ id: w.id, title: w.title, year: w.year }] : []))), [looking, page.own.waiting.rows]);
  const order = useMemo(() => opp?.keys ?? [], [opp]);

  const lead = overview.lead;
  const leadOpp = lead.action.do === "show" ? lead.action.id : null;
  const showing = leadOpp != null && chosen.against === leadOpp;
  const toQuestion = () => {
    toSection("waiting-heading");
    requestAnimationFrame(() => document.getElementById("waiting-heading")?.focus({ preventScroll: true }));
  };
  const leadAct = () => {
    if (lead.action.do === "show") {
      if (!showing) pickOpp(lead.action.id);
      toSection("me-career");
    } else if (lead.action.do === "ask") toQuestion();
  };

  const fixWhere: Array<[string, string]> = [["Research", investigatorPath(token, "research")], ["Grants", investigatorPath(token, "grants")], ["Trials", investigatorPath(token, "trials")]];
  const funding = overview.funding;
  const change = overview.change;

  return (
    <div ref={root} className="flex flex-col" data-record="ready" data-overview>
      {/* Who they are, with their background one press away at the right edge. Compact: the page is about their work. */}
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-[clamp(28px,3.6vw,48px)]">
        {/* The photo is theirs to change with one press, as it has been (owner's request, 2026-12-30). */}
        <div data-header="overview" className="flex min-w-0 items-start gap-x-[18px]">
          {/* Centred on the name, not on the name and the line under it (owner's request, 2026-12-31). */}
          <MePhoto token={token} photo={photo} ring={ring} size={72} edit={!looking} beside="text-orbit-h1" />
          <div className="min-w-0">
            {/* The name as large as the office sees it on the person's page, degrees small beside it (owner's request, 2026-12-31). */}
            <h1 className="m-0 text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">
              {page.name}
              {record.who.degrees ? <small className="pl-3 text-[0.5em] font-normal tracking-normal text-orbit-muted">{record.who.degrees}</small> : null}
            </h1>
            {record.who.roleLine || record.who.profileUrl ? (
              <p className="mb-0 mt-2 text-[16px] leading-[1.4] text-orbit-text">
                {record.who.roleLine}
                {record.who.roleLine && record.who.profileUrl ? " · " : null}
                {record.who.profileUrl ? (
                  <a href={record.who.profileUrl} target="_blank" rel="noopener noreferrer" className={ext}>
                    UCSF profile<span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : null}
              </p>
            ) : null}
          </div>
        </div>
        {/* At the right edge, with an arrow that says it opens something below and turns over once it has (owner's request, 2026-12-31). */}
        <button type="button" aria-expanded={settings} aria-controls="me-settings" data-fk="settings" onClick={() => setSettings((v) => !v)} className={cn(pillQuiet, "ml-auto")}>
          {looking ? "Background" : "Background and settings"}
          <svg aria-hidden="true" data-arrow={settings ? "up" : "down"} viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={cn("flex-none motion-safe:transition-transform", settings && "rotate-180")}>
            <path d="M2.5 4.5 6 8l3.5-3.5" />
          </svg>
        </button>
      </header>

      {settings ? (
        <section id="me-settings" aria-label={looking ? "Background" : "Background and settings"} data-settings className="mt-[18px] grid gap-x-12 gap-y-9 rounded-[12px] border border-orbit-line/80 bg-orbit-panel/60 p-[clamp(16px,2.4vw,24px)] motion-safe:animate-orbit-in min-[1001px]:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-5">
            {record.who.brief ? (
              <div data-brief className="flex flex-col gap-1">
                <h2 className={sub}>About your work</h2>
                <p className={cn(body, "max-w-[70ch]")}>{record.who.brief.text}</p>
                <p className={note}>{record.who.brief.from}</p>
              </div>
            ) : null}
            <PersonBackground research={{ summary: record.background }} />
            {/* Where the record is from, kept here now that the line beside the name is gone. */}
            <p data-source className={cn(note, "flex items-center gap-2")}>
              {looking ? "This record" : "Your record"} is gathered by Atlas.{page.asOf ? ` Updated ${page.asOf}.` : ""}
              <HelpMark about="Where it comes from">From PubMed, NIH RePORTER and ClinicalTrials.gov.</HelpMark>
            </p>
          </div>
          <div className="flex min-w-0 flex-col gap-9">
            <div className="flex flex-col gap-1.5">
              <h2 className={sub}>Photo</h2>
              <p className={cn(body, "flex max-w-[52ch] items-center gap-2")}>
                {looking ? "Only they can change their photo." : "Select the photo beside your name to change it."}
                {looking ? null : <HelpMark about="Who sees it">{page.office} sees the same photo.</HelpMark>}
              </p>
            </div>
            <BriefCadence token={token} cadence={page.own.cadence} office={page.own.office} title={sub} />
            {/* Learned from private answers, so it is left out where someone else is looking. */}
            {looking ? null : <LearnedPart token={token} page={page.own} after={refresh} className="min-w-0" title={sub} />}
          </div>
        </section>
      ) : null}

      {/* One thing worth their attention, and one action. The sentence runs the width of the page, and breaks only where a line is full. */}
      <section aria-labelledby="me-lead" data-lead={lead.rule} className="py-[clamp(24px,2.2vw,30px)]">
        <p className={eyebrow}>{lead.eyebrow}</p>
        <h2 id="me-lead" className="m-0 mt-2.5 text-pretty font-orbit-serif text-[clamp(27px,2.4vw+6px,40px)] font-normal leading-[1.14] tracking-[-0.02em] text-orbit-ink">
          {lead.text}
        </h2>
        {lead.sub ? <p className="mb-0 mt-3 max-w-[720px] text-pretty text-[16px] leading-[1.5] text-orbit-text">{lead.sub}</p> : null}
        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2">
          {lead.action.do === "open" ? (
            <Link href={lead.action.href} prefetch={false} data-fk="lead-act" className={pillMain}>
              {lead.action.label}
            </Link>
          ) : (
            <button type="button" data-fk="lead-act" aria-pressed={lead.action.do === "show" ? showing : undefined} onClick={leadAct} className={pillMain}>
              {showing ? (opp && opp.keys.length === 1 ? "Showing the record" : `Showing the ${opp?.keys.length ?? ""} records`) : lead.action.label}
            </button>
          )}
          {lead.second ? (
            <Link href={lead.second.href} prefetch={false} data-fk="lead-2" onClick={leadOpp && lead.second.href.includes("/opportunities/") ? () => leaving(leadOpp) : undefined} className={textLink}>
              {lead.second.label}&nbsp;<span aria-hidden="true">→</span>
            </Link>
          ) : null}
        </div>
      </section>

      {/* Their work on one line of time, read against an opportunity. */}
      <section aria-labelledby="me-career" data-career={drawing ? "drawing" : "none"} data-lit={opp?.id} className="scroll-mt-4 border-t border-orbit-line pt-[18px]">
        <div className="flex flex-wrap items-baseline gap-x-[22px] gap-y-1">
          <h2 id="me-career" className="m-0 font-orbit-serif text-[25px] font-[500] leading-[1.25] tracking-[-0.01em] text-orbit-ink">
            Your work over time
          </h2>
          <p className="m-0 flex items-center gap-2 text-[14px] text-orbit-muted">
            {drawing ? "Papers, grants and studies on one line of time." : career.sentence}
            {drawing ? <HelpMark about="What a mark holds">Select any mark to see what it is.</HelpMark> : null}
          </p>
        </div>

        {drawing ? (
          <div className="mt-4 flex flex-wrap items-start gap-x-11 gap-y-7">
            <div className="min-w-0 flex-[999_1_560px]">
              {/* The drawing first; what to read it against comes under it (owner's request, 2026-12-31). */}
              <div>
                <OverviewTimeline career={career} papers={papers} lit={lit} order={order} picked={chosen.rec} onPick={pickRec} labels={labels} tints={tints} lanes={overview.lanes} checked={page.asOf} unsure={unsure} onUnsure={toQuestion} />
              </div>
              {career.notes
                .filter((n) => !/not loaded yet/.test(n))
                .map((n) => (
                  <p key={n} data-career-note className={cn(fine, "mt-2")}>
                    {n}
                  </p>
                ))}

              {overview.opps.length ? (
                <div role="group" aria-label="Show the records behind an open opportunity" className="mt-6 flex flex-wrap gap-2.5">
                  <p className="m-0 flex-[0_0_100%] text-[14px] text-orbit-text">Choose an open opportunity to see which of your records Prospera cited for it.</p>
                  {(allOpps ? overview.opps : overview.opps.slice(0, OPPS_FIRST)).map((o) => {
                    const on = o.id === chosen.against;
                    return (
                      <button key={o.id} type="button" aria-pressed={on} data-opp={o.id} data-fk={`opp-${o.id}`} onClick={() => pickOpp(o.id)} title={o.title} className={cn("flex min-w-0 max-w-[560px] flex-[1_1_300px] flex-col gap-[3px] rounded-[12px] border px-4 py-3 text-left motion-safe:transition-colors", on ? "border-orbit-ink bg-orbit-raised" : "border-orbit-line/80 bg-orbit-panel/60 hover:border-orbit-muted")}>
                        <span className="line-clamp-2 font-orbit-serif text-[19px] leading-[1.25] text-orbit-ink">{o.title}</span>
                        <span className="text-[13.5px] text-orbit-text">{o.meta}</span>
                        <span className="text-[13.5px] font-semibold text-orbit-ink">{on ? (o.keys.length === 1 ? "Showing the record behind it" : `Showing the ${o.keys.length} records behind it`) : o.hint}</span>
                      </button>
                    );
                  })}
                  {overview.opps.length > OPPS_FIRST && !allOpps ? (
                    <button type="button" data-more-opps onClick={() => setMore(true)} className={cn(textLink, "flex-[0_0_100%] text-[14px]")}>
                      {`Show ${overview.opps.length - OPPS_FIRST} more`}
                    </button>
                  ) : null}
                </div>
              ) : (
                <p data-no-opps className="mb-0 mt-6 max-w-[760px] text-[14px] text-orbit-text">
                  No open notice draws on your records right now. When one does, it appears here with the records behind it.
                </p>
              )}

              {opp ? (
                <div data-selection className="mt-3 flex flex-wrap items-center gap-x-[22px] gap-y-0.5 rounded-[12px] border border-orbit-line/80 bg-orbit-panel/60 px-4 py-2 motion-safe:animate-orbit-in">
                  <p className="m-0 flex-[999_1_320px] py-1.5 text-[15px] text-orbit-ink">
                    Showing only the <strong className="font-semibold">{opp.keys.length === 1 ? "one record" : `${opp.keys.length} records`}</strong> Prospera cited for “{opp.title}”. Everything else is dimmed.
                  </p>
                  {/* Why these records: the reasons are on the opportunity's own page, opened there (owner's request, 2026-12-31). */}
                  <Link href={evidenceFromOverview(token, opp.id, chosen.rec)} prefetch={false} data-fk="read-evidence" onClick={() => leaving(opp.id)} className={textLink}>
                    Read the evidence&nbsp;<span aria-hidden="true">→</span>
                  </Link>
                  <Link href={opportunityFromOverview(token, opp.id, chosen.rec)} prefetch={false} data-fk="open-opp" onClick={() => leaving(opp.id)} className={textLink}>
                    Open the opportunity&nbsp;<span aria-hidden="true">→</span>
                  </Link>
                  <button type="button" data-fk="clear" onClick={() => clear()} className={pillQuiet}>
                    Clear selection
                  </button>
                </div>
              ) : null}
            </div>

            <aside aria-labelledby="me-records" data-records={opp ? "cited" : "current"} className="min-w-0 flex-[1_1_340px] pt-0.5">
              <h3 id="me-records" className={cn(eyebrow, "text-orbit-text")}>
                {opp ? (opp.keys.length === 1 ? "The record behind this opportunity" : `The ${opp.keys.length} records behind this opportunity`) : "Recent and open records"}
              </h3>
              <p className="mb-0 mt-1 flex items-center gap-2 text-[13.5px] text-orbit-muted">
                Open one to see its date, your role and where it came from.
                {opp ? <HelpMark about="How they were found" align="end">Found by PubMed, NIH or registry number when the match was made.</HelpMark> : null}
              </p>
              <ol className="m-0 mt-2.5 list-none border-t border-orbit-rule p-0">
                {rows.map((r) => {
                  const open = r.key === chosen.rec;
                  const n = opp ? opp.keys.indexOf(r.key) : -1;
                  const aside = !base.includes(r.key) ? (opp ? "Selected on the timeline, not cited here · " : "Selected on the timeline · ") : "";
                  return (
                    <li key={r.key} data-row={r.key} className="border-b border-orbit-rule">
                      <button type="button" aria-expanded={open} data-fk={`row-${r.key}`} onClick={() => pickRec(r.key)} className="grid min-h-[58px] w-full grid-cols-[24px_minmax(0,1fr)_16px] items-start gap-3 px-1 py-2.5 text-left hover:bg-orbit-panel/60">
                        <Badge n={n >= 0 ? n + 1 : null} kind={r.kind} theme={themeOf(r.key)} tint={tints[r.key]?.color ?? null} />
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="text-[13px] text-orbit-muted">
                            {aside}
                            {r.line}
                          </span>
                          <span className="text-[15.5px] leading-[1.35] text-orbit-ink">{r.title}</span>
                        </span>
                        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={cn("mt-[5px] text-orbit-ink motion-safe:transition-transform", open ? "rotate-180" : "")}>
                          <path d="M3 5l4 4 4-4" />
                        </svg>
                      </button>
                      {open ? (
                        <div data-row-detail className="pb-3.5 pl-10 pr-1 motion-safe:animate-orbit-in">
                          <dl className="m-0 grid grid-cols-[78px_minmax(0,1fr)] gap-x-3 gap-y-[5px] text-[14px]">
                            <dt className="text-orbit-muted">Date</dt>
                            <dd className="m-0 text-orbit-ink">{r.date}</dd>
                            <dt className="text-orbit-muted">Your role</dt>
                            <dd className="m-0 text-orbit-ink">{r.role ?? "Not on record"}</dd>
                            {r.theme ? (
                              <>
                                <dt className="text-orbit-muted">Theme</dt>
                                <dd className="m-0 text-orbit-ink">{r.theme}</dd>
                              </>
                            ) : null}
                            <dt className="text-orbit-muted">Source</dt>
                            <dd className="m-0 text-orbit-ink">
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
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-0.5">
                            <Link href={`${investigatorPath(token, r.tab)}${r.anchor ? `#${r.anchor}` : ""}`} prefetch={false} data-fk={`where-${r.key}`} className={cn(textLink, "flex-[999_1_180px] text-[14.5px]")}>
                              <span>
                                {r.where}&nbsp;<span aria-hidden="true">→</span>
                              </span>
                            </Link>
                            {rows.length > 1 ? (
                              <span className="inline-flex items-center gap-2 text-[13px] text-orbit-text">
                                <button type="button" aria-label="Previous record" disabled={at <= 0} onClick={() => step(-1)} className={cn(pillQuiet, "w-[44px] px-0")}>
                                  ‹
                                </button>
                                <span>{`${at + 1} of ${rows.length}`}</span>
                                <button type="button" aria-label="Next record" disabled={at >= rows.length - 1} onClick={() => step(1)} className={cn(pillQuiet, "w-[44px] px-0")}>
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
              {!rows.length ? <p className="mb-0 mt-3 text-[14px] text-orbit-muted">Nothing to list yet.</p> : null}
              {opp ? (
                <Link href={evidenceFromOverview(token, opp.id, chosen.rec)} prefetch={false} data-fk="read-evidence-list" onClick={() => leaving(opp.id)} className={cn(pillQuiet, "mt-3.5 self-start")}>
                  Read the evidence&nbsp;<span aria-hidden="true">→</span>
                </Link>
              ) : null}
              <p className={cn(fine, "mt-2.5")}>The complete lists are in Research, Grants and Trials.</p>
            </aside>
          </div>
        ) : (
          <p data-career-note className="mb-0 mt-3 max-w-[760px] text-[14px] text-orbit-text">
            Nothing on your record has a date yet, so there is no line of time to draw. This fills in as your record does.
          </p>
        )}
        <p role="status" aria-live="polite" data-said className="sr-only">
          {said}
        </p>
      </section>

      {/* Funding in a sentence, and the question only they can answer. */}
      <div className="mt-11 flex flex-wrap gap-x-14">
        <section aria-labelledby="me-funding" data-funding-note={funding.state} className={col}>
          <p className={eyebrow}>From the Grants lane</p>
          <h2 id="me-funding" className={head}>
            {funding.own}
          </h2>
          {funding.shared ? <p className={para}>{funding.shared}</p> : null}
          {funding.bars.length ? (
            <div className="mt-[18px] flex max-w-[560px] flex-col gap-3">
              <ul aria-label="Grants still running, from today to the day each ends" className="m-0 flex list-none flex-col gap-3 p-0">
                {funding.bars.map((b) => (
                  <li key={b.key} data-funding-bar={b.kind} className="flex flex-col gap-[5px]">
                    <div className="flex flex-wrap justify-between gap-x-3 text-[13.5px] text-orbit-ink">
                      <span>
                        <strong className="font-semibold">{b.tag}</strong> · {b.name}
                        {b.kind === "own" && tints[`g:${b.key}`] ? <span data-funding-theme className="text-orbit-text"> · {tints[`g:${b.key}`]!.name}</span> : null}
                      </span>
                      <span className="text-orbit-text">{b.ends}</span>
                    </div>
                    <div aria-hidden="true" className="relative h-[10px] rounded-[3px] bg-orbit-raised">
                      <div className={cn("absolute inset-y-0 left-0 rounded-[3px]", b.kind === "own" ? "bg-orbit-text" : "bg-orbit-muted")} style={{ width: `${(b.width * 100).toFixed(1)}%`, ...(b.kind === "shared" ? { backgroundImage: HATCH } : {}), ...(b.kind === "own" && tints[`g:${b.key}`] ? { background: tints[`g:${b.key}`]!.color } : {}) }} />
                    </div>
                  </li>
                ))}
              </ul>
              {funding.until ? (
                <div aria-hidden="true" className="flex justify-between text-[12px] text-orbit-muted">
                  <span>Today</span>
                  <span>{funding.until}</span>
                </div>
              ) : null}
            </div>
          ) : null}
          <Link href={funding.open.href} prefetch={false} data-fk="open-grant" className={cn(textLink, "mt-2")}>
            {funding.open.label}&nbsp;<span aria-hidden="true">→</span>
          </Link>
          <p className={fine}>Renewal timing and the full funding picture are in Grants.</p>
        </section>

        <div className={col}>
          <OverviewQuestion token={token} list={page.own.waiting} office={page.office} looking={looking} fix={fix} />
        </div>
      </div>

      {/* What the dated records show, apart from what they say they want next. */}
      <div className="flex flex-wrap gap-x-14">
        <section aria-labelledby="me-changed" data-change={change.periods.length ? "periods" : "none"} className={col}>
          <p className={eyebrow}>From your dated records</p>
          <h2 id="me-changed" className={head}>
            How my work has changed
          </h2>
          <p className="mb-0 mt-2.5 max-w-[560px] text-pretty font-orbit-serif text-[19px] leading-[1.4] text-orbit-ink">{change.head}</p>
          {change.periods.length ? (
            <ul aria-label="Your papers by theme, in the early, middle and recent years" className="m-0 mt-[18px] flex max-w-[560px] list-none flex-col gap-3.5 p-0">
              {change.periods.map((pd) => (
                <li key={pd.label} data-period={pd.label} className="grid grid-cols-[74px_minmax(0,1fr)] items-center gap-x-3.5 gap-y-1">
                  <span className="text-[13.5px] tabular-nums text-orbit-ink">{pd.label}</span>
                  <div aria-hidden="true" className="flex h-3 gap-0.5">
                    {pd.segs.length ? pd.segs.map((sg) => <span key={sg.k} className="rounded-[2px]" style={{ flex: `${sg.n} 1 0`, background: themeLook.get(sg.k)?.color ?? "rgb(var(--orbit-muted))" }} />) : <span className="flex-1 rounded-[2px] bg-orbit-raised" />}
                  </div>
                  <span />
                  <span className="text-[13.5px] text-orbit-text">{pd.note}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <p className={cn(fine, "mt-4 flex max-w-[560px] items-center gap-2")}>
            Worked out from the papers on your record{page.asOf ? `, updated ${page.asOf}` : ""}.
            <HelpMark about="How it is worked out">From their dates and themes. Nothing here is written by staff.</HelpMark>
          </p>
          <Link href={investigatorPath(token, "research")} prefetch={false} data-fk="to-themes" className={textLink}>
            See your themes in Research&nbsp;<span aria-hidden="true">→</span>
          </Link>
        </section>

        <div className={col}>
          <OverviewInterests token={token} page={page.own} after={refresh} />
        </div>
      </div>

      <div className="border-t border-orbit-rule pb-2 pt-[18px]">
      <p data-record-note className={cn(fine, "max-w-[100ch]")}>
        Where your record comes from: papers from PubMed, grants from NIH RePORTER and studies from ClinicalTrials.gov, gathered by Atlas. Papers are counted only where it has been checked that they are yours, and {page.office} sees the same record.{" "}
        {fix ? (
          <span data-fix-where>
            If something is wrong, fix it where it is listed:{" "}
            {fixWhere.map(([word, href], i) => (
              <span key={href}>
                {i ? (i === fixWhere.length - 1 ? " or " : ", ") : null}
                <Link href={href} prefetch={false} className={ext}>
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
    </div>
  );
}
