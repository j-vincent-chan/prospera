"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { button, field, labelled, overline, quiet, td, th } from "@/components/orbit/opportunity/styles";
import { AtlasCanvas } from "@/components/orbit/people/atlas-canvas";
import type { EngineInput } from "@/components/orbit/people/atlas-engine";
import { RUNWAY_TONE } from "@/components/orbit/people/people-atlas-screen";
import { PersonPhotoControl } from "@/components/orbit/people/person-photo";
import { PersonScreen } from "@/components/orbit/people/person-screen";
import { RunwayChartView } from "@/components/orbit/people/runway-chart";
import { fingerprintLabels, fingerprintReadout, geo, glyph, hexOf, PLAIN_GLYPH } from "@/lib/orbit/atlas/geometry";
import { NET_DEFAULT_READOUT, netModel, netReadout } from "@/lib/orbit/atlas/network";
import { ORBIT_ROOT, withCommunity } from "@/lib/orbit/paths";
import type { PersonPage } from "@/lib/orbit/people/model";
import { grantRoleWord, grantStatusWord, PERSON_TABS, RUNWAY_CAVEAT, type ConnectionRow, type PersonTab, type ResearchView, type Runway } from "@/lib/orbit/people/research";
import { cn } from "@/lib/utils/cn";

const h2 = "font-orbit-serif text-[21px] font-[500] leading-[1.3] tracking-[-0.012em] text-orbit-ink";
const body = "text-[15px] leading-[1.55] text-orbit-text";
const small = "text-[13px] text-orbit-muted";
const chip = "inline-flex items-center border border-orbit-line px-2.5 py-[3px] text-[14px] text-orbit-text";
const RUNWAY_EDGE: Record<Runway["tone"], string> = { critical: "border-b-orbit-red", warning: "border-b-orbit-amber", neutral: "border-b-orbit-line", unknown: "border-b-orbit-rule" };
const PAPERS_STEP = 50;

function RunwayTile({ runway }: { runway: Runway }) {
  return (
    <div data-runway={runway.tone} className={cn("flex min-w-[200px] flex-col gap-1 border-b-4 bg-orbit-panel px-4 py-3", RUNWAY_EDGE[runway.tone])}>
      <p className={cn(overline, "text-orbit-muted")}>Funding runway</p>
      <p className={cn("font-orbit-serif text-[27px] leading-tight", RUNWAY_TONE[runway.tone])}>{runway.value}</p>
      <p className={small}>{runway.subtext}</p>
    </div>
  );
}

/** What stands where Atlas holds nothing for a section. */
function Nothing({ what }: { what: string }) {
  return <p className="text-[14px] text-orbit-muted">{`No ${what} on record in Atlas.`}</p>;
}

function Summary({ research, go }: { research: ResearchView; go: (tab: PersonTab) => void }) {
  const s = research.summary;
  return (
    <div className="flex max-w-[1040px] flex-col gap-8">
      <dl className="grid gap-x-12 gap-y-5 min-[701px]:grid-cols-2">
        <div className="flex flex-col gap-1">
          <dt className={cn(overline, "text-orbit-muted")}>Title</dt>
          <dd className="font-orbit-serif text-orbit-lead text-orbit-ink">{s.title ?? <span className="text-orbit-muted">Not on file</span>}</dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className={cn(overline, "text-orbit-muted")}>Department</dt>
          <dd className="font-orbit-serif text-orbit-lead text-orbit-ink">{s.department ?? <span className="text-orbit-muted">Not on file</span>}</dd>
        </div>
      </dl>

      <section aria-labelledby="person-education" className="flex flex-col gap-3">
        <h2 id="person-education" className={h2}>
          Education and training
        </h2>
        {s.education?.length ? (
          <table role="table" className="w-full border-separate border-spacing-0 max-[900px]:block">
            <thead role="rowgroup" className="max-[900px]:hidden">
              <tr role="row">
                {["Stage", "Where", "Years", "Source"].map((h) => (
                  <th key={h} role="columnheader" scope="col" className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup" className="max-[900px]:block">
              {s.education.map((e, i) => (
                <tr key={i} role="row" className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-2.5">
                  <td role="cell" className={cn(td, "text-orbit-ink")}>
                    {[e.label, e.detail].filter(Boolean).join(", ") || "Not given"}
                  </td>
                  <td role="cell" data-l="Where" className={cn(td, labelled, "text-orbit-text")}>
                    {e.organization ?? "Not given"}
                  </td>
                  <td role="cell" data-l="Years" className={cn(td, labelled, "font-orbit-mono text-[13px] text-orbit-text")}>
                    {e.years ?? "Not given"}
                  </td>
                  <td role="cell" data-l="Source" className={cn(td, labelled, "text-orbit-muted")}>
                    {e.source}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Nothing what="education or training" />
        )}
      </section>

      <section aria-labelledby="person-glance" className="flex flex-col gap-3">
        <h2 id="person-glance" className={h2}>
          At a glance
        </h2>
        <div className="flex flex-wrap items-stretch gap-x-8 gap-y-4">
          <ul className="grid flex-[1_1_420px] grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-x-4 gap-y-3">
            {s.glance.map((g) => (
              <li key={g.label}>
                <button type="button" onClick={() => go(g.tab)} className="flex min-h-[44px] w-full flex-col items-start text-left hover:bg-orbit-raised">
                  <span className={cn("font-orbit-serif leading-tight text-orbit-ink", g.big ? "text-[27px]" : "text-[18px] text-orbit-text")}>{g.value}</span>
                  <span className="text-[14px] text-orbit-muted">{g.label}</span>
                </button>
              </li>
            ))}
          </ul>
          <RunwayTile runway={s.runway} />
        </div>
      </section>

      <section aria-labelledby="person-overview" className="flex flex-col gap-3">
        <h2 id="person-overview" className={h2}>
          Research overview
        </h2>
        {s.overview ? (
          <>
            <p className="max-w-[76ch] font-orbit-serif text-orbit-lead text-orbit-text">{s.overview.text}</p>
            <p className={small}>{s.overview.from}</p>
          </>
        ) : (
          <Nothing what="research overview" />
        )}
      </section>

      <section aria-labelledby="person-works" className="flex flex-col gap-3">
        <h2 id="person-works" className={h2}>
          Works on
        </h2>
        {s.worksOn.length ? (
          <ul className="flex flex-wrap gap-2">
            {s.worksOn.map((w) => (
              <li key={w} className={chip}>
                {w}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[14px] text-orbit-muted">Nothing to group yet: no paper carries a subject.</p>
        )}
      </section>

      <section aria-labelledby="person-methods" className="flex flex-col gap-3">
        <h2 id="person-methods" className={h2}>
          Methods and models
        </h2>
        {s.methods.length ? (
          <ul className="flex flex-wrap gap-2">
            {s.methods.map((m) => (
              <li key={m} className={chip}>
                {m}
              </li>
            ))}
          </ul>
        ) : (
          <Nothing what="methods or models" />
        )}
      </section>

      <section aria-labelledby="person-recent" className="flex flex-col gap-3">
        <h2 id="person-recent" className={h2}>
          Recent focus
        </h2>
        {s.recent ? (
          <>
            <p className={body}>{s.recent.sentence}</p>
            {s.recent.latest ? (
              <p className="flex flex-col gap-0.5">
                <span className={small}>Latest paper</span>
                <span className="flex gap-3 text-[15px] text-orbit-ink">
                  <span className="font-orbit-mono text-[13px] text-orbit-muted">{s.recent.latest.year}</span>
                  {s.recent.latest.title}
                </span>
              </p>
            ) : null}
            <p>
              <button type="button" className={quiet} onClick={() => go("papers")}>
                Open the papers
              </button>
            </p>
          </>
        ) : (
          <p className="text-[14px] text-orbit-muted">No dated paper on record.</p>
        )}
      </section>
    </div>
  );
}

function Research({ research }: { research: ResearchView }) {
  const r = research.research;
  const [theme, setTheme] = useState<number | null>(null);
  const [who, setWho] = useState<0 | 1 | 2>(0);
  const [hover, setHover] = useState<string | null>(null);
  const G = useMemo(() => geo(research.fingerprint), [research.fingerprint]);
  const labels = useMemo(() => fingerprintLabels(G), [G]);
  const input = useMemo<EngineInput>(() => ({ mode: "print", person: research.fingerprint, theme, who }), [research.fingerprint, theme, who]);
  const word = "accepted";
  const toggle = (k: number) => setTheme((t) => (t === k ? null : k));
  const picked = theme != null ? r.rows.find((x) => x.k === theme) : null;
  const readout = hover ?? (picked ? `${picked.name} is highlighted. Select it again to show every theme.` : "Point at the fingerprint to read a year. Select a theme to highlight it.");

  if (!r.rows.length)
    return (
      <div className="flex max-w-[760px] flex-col gap-3">
        <h2 className={h2}>Themes over time</h2>
        <p className={body}>{r.sentence}</p>
      </div>
    );

  return (
    <div className="grid gap-x-12 gap-y-8 min-[901px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-4">
        <h2 className={h2}>Themes over time</h2>
        <p className={body}>{r.sentence}</p>
        <ul className="flex flex-col">
          {r.rows.map((row) => (
            <li key={row.k} className="flex flex-col gap-1.5 border-t border-orbit-rule py-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <button type="button" aria-pressed={theme === row.k} onClick={() => toggle(row.k)} className={cn("inline-flex min-h-[44px] items-center gap-2.5 text-left text-[16px] font-semibold hover:underline hover:underline-offset-4", theme === row.k ? "text-white" : "text-orbit-ink")}>
                  <span aria-hidden="true" style={{ background: hexOf(row.rgb) }} className="size-3 flex-none" />
                  {row.name}
                </button>
                <span className="text-[14px] text-orbit-text">
                  {row.papers} {row.papers === 1 ? "paper" : "papers"}
                </span>
                <span className="text-[14px] text-orbit-muted">{row.led ? `${row.led} led` : "none led"}</span>
              </div>
              {row.line ? <p className="text-[14px] text-orbit-text">{row.line}</p> : null}
              <div aria-hidden="true" className="flex h-4 gap-[2px]">
                {row.strip.map((c, i) => (
                  <span key={i} style={{ background: c ? `rgba(${row.rgb.join(",")},${(0.3 + 0.7 * c).toFixed(2)})` : "rgba(255,255,255,.05)" }} className="min-w-0 flex-1" />
                ))}
              </div>
            </li>
          ))}
        </ul>
        {r.years.length ? (
          <p aria-hidden="true" className="flex justify-between font-orbit-mono text-[12px] text-orbit-muted">
            <span>{r.years[0]}</span>
            <span>{r.years[r.years.length - 1]}</span>
          </p>
        ) : null}
        <p className={small}>In each strip a cell is a year, left to right, and stronger colour means more {word} papers.</p>
      </div>

      <div className="flex flex-col items-center gap-3">
        <div className="relative my-4 aspect-square w-[min(100%,340px)] min-[561px]:my-12 min-[561px]:w-[clamp(240px,calc(100%-220px),440px)]">
          <AtlasCanvas
            input={input}
            label={r.alt}
            className="size-full cursor-crosshair"
            onHover={(at) => setHover(at?.kind === "theme" ? (fingerprintReadout(G, at)?.replace("accepted", word) ?? null) : null)}
            onPick={(at) => {
              if (at.kind === "theme") toggle(at.k);
            }}
          />
          {labels.map((l) => (
            <button
              key={l.k}
              type="button"
              aria-pressed={theme === l.k}
              onClick={() => toggle(l.k)}
              style={{ left: `${l.x}%`, top: `${l.y}%`, transform: `translate(${l.side > 0 ? "0" : l.side < 0 ? "-100%" : "-50%"},${l.side ? "-50%" : l.vs > 0 ? "0" : "-100%"})` }}
              className={cn("absolute z-10 hidden max-w-[136px] items-center gap-1.5 border bg-orbit-ground/80 px-2 py-1 text-left text-[13px] font-semibold leading-tight min-[561px]:inline-flex", theme === l.k ? "border-white/60 text-white" : "border-white/15 text-orbit-ink hover:border-white/40")}
            >
              <span aria-hidden="true" style={{ background: hexOf(l.rgb) }} className="size-3 flex-none" />
              {l.name}
            </button>
          ))}
        </div>
        <p aria-live="polite" className="min-h-[1.5em] text-center text-[14px] text-orbit-ink">
          {readout}
        </p>
        <p className={cn(small, "max-w-[52ch] text-center")}>Angle is theme. Rings are years, with the oldest at the centre. The brightest dashes are papers they led, as first or last author.</p>
        <div role="group" aria-label="Show papers by authorship" className="flex flex-wrap justify-center gap-x-5">
          {(
            [
              [0, "All papers", r.who.all],
              [1, "Led", r.who.led],
              [2, "Other contributions", r.who.other],
            ] as const
          ).map(([id, text, n]) => (
            <button key={id} type="button" aria-pressed={who === id} onClick={() => setWho(id)} className={cn("inline-flex min-h-[44px] items-center gap-1.5 border-b-2 text-[14px]", who === id ? "border-orbit-blue font-semibold text-white" : "border-transparent text-orbit-muted hover:text-orbit-ink")}>
              {text}
              <span className="font-orbit-mono text-[12px] text-orbit-muted">{n}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function ConnectionList({ title, rows, dashed, focus, setFocus }: { title: string; rows: ConnectionRow[]; dashed?: boolean; focus: number | null; setFocus: (i: number | null) => void }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, 5);
  return (
    <section className="flex flex-col gap-2">
      <h2 className={h2}>{title}</h2>
      <ul className="flex flex-col gap-2">
        {shown.map((c) => (
          <li
            key={c.index}
            onPointerEnter={() => setFocus(c.index)}
            onPointerLeave={() => setFocus(null)}
            onFocus={() => setFocus(c.index)}
            onBlur={() => setFocus(null)}
            className={cn("flex min-h-[56px] flex-col justify-center border px-3.5 py-2", dashed ? "border-dashed" : "", focus === c.index ? "border-white/60 bg-orbit-raised" : "border-orbit-line")}
          >
            {c.href ? (
              <Link href={c.href} className="text-[16px] font-semibold text-orbit-ink underline decoration-orbit-blue/70 underline-offset-4 hover:text-orbit-ink">
                {c.name}
              </Link>
            ) : (
              <span tabIndex={0} className="text-[16px] font-semibold text-orbit-ink">
                {c.name} <span className="text-[13px] font-normal text-orbit-muted">· not in this directory</span>
              </span>
            )}
            <span className="text-[14px] text-orbit-text">{c.line}</span>
          </li>
        ))}
      </ul>
      {rows.length > 5 ? (
        <p>
          <button type="button" className={quiet} onClick={() => setAll((v) => !v)}>
            {all ? "Show fewer" : `Show all ${rows.length}`}
          </button>
        </p>
      ) : null}
    </section>
  );
}

function Connections({ research }: { research: ResearchView }) {
  const c = research.connections;
  const [listFocus, setListFocus] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const net = c.net;
  const model = useMemo(() => (net ? netModel(net.net, net.me) : null), [net]);
  const focus = listFocus ?? pinned;
  const input = useMemo<EngineInput | null>(() => (net && model ? { mode: "net", person: research.fingerprint, net: net.net, model, focus } : null), [net, model, research.fingerprint, focus]);

  if (!net || !model || !input)
    return (
      <div className="flex max-w-[760px] flex-col gap-3">
        <h2 className={h2}>Connections</h2>
        <p className={body}>{c.sentence}</p>
        <p className={small}>The map of co-authors is drawn by Atlas, from accepted papers two people share.</p>
      </div>
    );

  return (
    <div className="grid gap-x-12 gap-y-8 min-[901px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-6">
        <p className={body}>{c.sentence}</p>
        <ConnectionList title="Has published with" rows={c.core} focus={focus} setFocus={setListFocus} />
        <ConnectionList title="Shared subjects, no joint paper" rows={c.fresh} dashed focus={focus} setFocus={setListFocus} />
        {!c.core.length && !c.fresh.length ? <p className="text-[14px] text-orbit-muted">Nobody else in Atlas shares a paper or a subject yet.</p> : null}
      </div>
      <div className="flex flex-col items-center gap-3">
        <p aria-live="polite" className="min-h-[3em] text-center text-[14px] text-orbit-ink">
          {hover != null ? netReadout(net.net, model, hover) : pinned != null ? netReadout(net.net, model, pinned) : NET_DEFAULT_READOUT}
        </p>
        <AtlasCanvas
          input={input}
          label={`Map of ${research.connections.core.length} co-authors and ${research.connections.fresh.length} people who share subjects. The two lists give the same information in text.`}
          className="aspect-square w-full max-w-[560px] cursor-crosshair"
          onHover={(at) => setHover(at?.kind === "person" ? at.index : null)}
          onPick={(at) => {
            if (at.kind === "person") setPinned((p) => (p === at.index ? null : at.index));
          }}
        />
        <p className={cn(small, "max-w-[52ch] text-center")}>{c.caption}</p>
      </div>
    </div>
  );
}

function Papers({ research }: { research: ResearchView }) {
  const p = research.papers;
  const [q, setQ] = useState("");
  const [theme, setTheme] = useState("all");
  const [role, setRole] = useState<"all" | "led" | "other">("all");
  const [shown, setShown] = useState(PAPERS_STEP);
  const themes = useMemo(() => Array.from(new Map(p.rows.map((r) => [String(r.themeK), r.theme])).entries()), [p.rows]);
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return p.rows.filter((r) => (theme === "all" || String(r.themeK) === theme) && (role === "all" || (role === "led") === r.led) && words.every((w) => `${r.title} ${r.journal ?? ""} ${r.year ?? ""} ${r.pmid}`.toLowerCase().includes(w)));
  }, [p.rows, q, theme, role]);
  const reset = () => setShown(PAPERS_STEP);
  return (
    <div className="flex flex-col gap-4">
      <h2 className={h2}>Papers</h2>
      <p className={body}>{p.line}</p>
      {p.rows.length ? (
        <>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
            <label className="flex flex-[1_1_280px] flex-col gap-1.5 text-[13px] text-orbit-muted min-[901px]:max-w-[420px]">
              Find a title, journal, year or PMID
              <input type="text" inputMode="search" value={q} onChange={(e) => (setQ(e.target.value), reset())} maxLength={120} autoComplete="off" spellCheck={false} className={field} />
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] text-orbit-muted">
              Theme
              <select value={theme} onChange={(e) => (setTheme(e.target.value), reset())} className={cn(field, "pr-8")}>
                <option value="all">All themes</option>
                {themes.map(([k, name]) => (
                  <option key={k} value={k}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] text-orbit-muted">
              Role
              <select value={role} onChange={(e) => (setRole(e.target.value as typeof role), reset())} className={cn(field, "pr-8")}>
                <option value="all">All</option>
                <option value="led">Led</option>
                <option value="other">Co-authored</option>
              </select>
            </label>
          </div>
          <p role="status" className={small}>
            Showing {Math.min(shown, found.length)} of {found.length} {found.length === 1 ? "paper" : "papers"}.
          </p>
          {found.length ? (
            <table role="table" className="w-full border-separate border-spacing-0 max-[900px]:block">
              <thead role="rowgroup" className="max-[900px]:hidden">
                <tr role="row">
                  {["Year", "Paper", "Theme", "Role"].map((h) => (
                    <th key={h} role="columnheader" scope="col" className={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody role="rowgroup" className="max-[900px]:block">
                {found.slice(0, shown).map((r) => (
                  <tr key={r.pmid} role="row" className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-2.5">
                    <td role="cell" className={cn(td, "font-orbit-mono text-[13px] text-orbit-muted min-[901px]:w-[8%]")}>
                      {r.year ?? "No year"}
                    </td>
                    <td role="cell" className={cn(td, "min-[901px]:w-[52%]")}>
                      {/^\d+$/.test(r.pmid) ? (
                        <a href={`https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`} target="_blank" rel="noopener noreferrer" className="text-orbit-ink hover:underline hover:underline-offset-4">
                          {r.title}
                        </a>
                      ) : (
                        <span className="text-orbit-ink">{r.title}</span>
                      )}
                      {r.journal ? <span className="block text-[13px] text-orbit-muted">{r.journal}</span> : null}
                      {r.note ? <span className="block text-[13px] text-orbit-amber">{r.note}</span> : null}
                    </td>
                    <td role="cell" data-l="Theme" className={cn(td, labelled, "text-orbit-text")}>
                      {r.theme}
                    </td>
                    <td role="cell" data-l="Role" className={cn(td, labelled, r.led ? "text-orbit-ink" : "text-orbit-text")}>
                      {r.role}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className={body}>No paper matches these filters.</p>
          )}
          {found.length > shown ? (
            <p>
              <button type="button" className={button} onClick={() => setShown((n) => n + PAPERS_STEP)}>
                Show {Math.min(PAPERS_STEP, found.length - shown)} more
              </button>
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function Grants({ research }: { research: ResearchView }) {
  const g = research.grants;
  return (
    <div className="flex flex-col gap-4">
      <h2 className={h2}>NIH grants</h2>
      <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
        <p className={cn(body, "flex-[1_1_360px]")}>{g.line}</p>
        <RunwayTile runway={research.summary.runway} />
      </div>
      {g.runway ? <RunwayChartView chart={g.runway} /> : null}
      {g.rows?.length ? (
        <table role="table" className="w-full border-separate border-spacing-0 max-[900px]:block">
          <thead role="rowgroup" className="max-[900px]:hidden">
            <tr role="row">
              {["Award family", "Years", "Status", "Their role", "Funded organization"].map((h) => (
                <th key={h} role="columnheader" scope="col" className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup" className="max-[900px]:block">
            {g.rows.map((r) => (
              <tr key={r.key} role="row" className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-2.5">
                <td role="cell" className={cn(td, "text-orbit-ink min-[901px]:w-[40%]")}>
                  {r.title}
                </td>
                <td role="cell" data-l="Years" className={cn(td, labelled, "font-orbit-mono text-[13px] text-orbit-text")}>
                  {r.years ?? "Not given"}
                </td>
                <td role="cell" data-l="Status" className={cn(td, labelled, r.status === "active" ? "text-orbit-mint" : "text-orbit-text")}>
                  {grantStatusWord(r)}
                </td>
                <td role="cell" data-l="Their role" className={cn(td, labelled, "text-orbit-text")}>
                  {r.roles.length ? r.roles.map(grantRoleWord).join(", ") : "Not given"}
                </td>
                <td role="cell" data-l="Funded organization" className={cn(td, labelled, "text-orbit-text")}>
                  {r.organization ?? "Not given"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <p className={small}>{g.runway ? "" : `${RUNWAY_CAVEAT} `}No dollar amounts are held or shown.</p>
    </div>
  );
}

const statusWord = (s: string | null): string => (s ? `${s[0]}${s.slice(1).toLowerCase().replaceAll("_", " ")}` : "Not given");

function Trials({ research }: { research: ResearchView }) {
  const t = research.trials;
  return (
    <div className="flex flex-col gap-4">
      <h2 className={h2}>Clinical trials</h2>
      <p className={body}>{t.line}</p>
      {t.rows?.length ? (
        <table role="table" className="w-full border-separate border-spacing-0 max-[900px]:block">
          <thead role="rowgroup" className="max-[900px]:hidden">
            <tr role="row">
              {["Study", "Phase", "Registry status", "Study start", "Their role"].map((h) => (
                <th key={h} role="columnheader" scope="col" className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup" className="max-[900px]:block">
            {t.rows.map((r) => (
              <tr key={r.nct} role="row" className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-2.5">
                <td role="cell" className={cn(td, "min-[901px]:w-[42%]")}>
                  <span className="text-orbit-ink">{r.title}</span>
                  <span className="block text-[13px] text-orbit-muted">{[r.nct, r.sponsor, ...r.conditions].filter(Boolean).join(" · ")}</span>
                </td>
                <td role="cell" data-l="Phase" className={cn(td, labelled, "text-orbit-text")}>
                  {r.phases.length ? r.phases.join(", ") : "Not given"}
                </td>
                <td role="cell" data-l="Registry status" className={cn(td, labelled, "text-orbit-text")}>
                  {statusWord(r.status)}
                </td>
                <td role="cell" data-l="Study start" className={cn(td, labelled, "font-orbit-mono text-[13px] text-orbit-text")}>
                  {r.start ? r.start.slice(0, 7) : "Not given"}
                </td>
                <td role="cell" data-l="Their role" className={cn(td, labelled, "text-orbit-text")}>
                  {r.role ?? "Not given"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <p className={small}>A study start describes the study, not the person’s part in it.</p>
    </div>
  );
}

/**
 * One person, in the style of Atlas's person page (owner's request,
 * 2026-12-24): Summary, Research, Connections, Papers, Grants and Trials,
 * and a Recommendations tab that holds what this office does with them:
 * what is open for them, and their history with this office.
 *
 * Everything arrives from the server at once, so a tab opens without a
 * wait. The address keeps the open tab, so a link can point at one.
 */
export function PersonAtlasScreen(props: {
  page: PersonPage;
  /** Null: there is no research record to show, and `missing` says why. */
  research: ResearchView | null;
  missing?: "not_in_atlas" | "unavailable";
  tab: PersonTab;
  community: string | null;
  /** Shown under Recommendations, after the history: the person's own link. */
  children?: ReactNode;
}) {
  const { research, ...rest } = props;
  return research ? <WithRecord {...rest} research={research} /> : <NoRecord {...rest} />;
}

const NO_RECORD = {
  not_in_atlas: (name: string) => `${name} is not in Atlas yet, so there is no research record to show. Prospera shows the papers, themes, awards and trials that Atlas holds, and keeps none of its own.`,
  unavailable: () => "Prospera’s copy of Atlas could not be read just now, so the research record is not shown. Try again shortly.",
} as const;

/**
 * A person with no research record on the page: Atlas does not hold them,
 * or its copy could not be read. What this office does with them is still
 * here, since that is the office's own record and not research evidence.
 */
function NoRecord({ page, missing = "not_in_atlas", community, children }: { page: PersonPage; missing?: "not_in_atlas" | "unavailable"; community: string | null; children?: ReactNode }) {
  const communities = page.meta.filter((m) => !/^\d|^No /.test(m));
  return (
    <div className="flex flex-col" data-person="atlas" data-record={missing}>
      <p className="pt-[clamp(14px,2vw,26px)]">
        <Link href={withCommunity(`${ORBIT_ROOT}/people`, community)} className={quiet}>
          <span aria-hidden="true">←</span> People
        </Link>
      </p>
      <header className="flex flex-col gap-3 pb-1 pt-2">
        <PersonPhotoControl id={page.id} name={page.name} photo={page.photo} mini={null} glyph={PLAIN_GLYPH} />
        <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">{page.name}</h1>
        <p className="text-[15px] text-orbit-text">{page.overline}</p>
        {communities.length ? <p className="text-[14px] text-orbit-muted">{communities.join(" · ")}</p> : null}
        <p data-no-record className="max-w-[76ch] border-l-2 border-orbit-rule py-1 pl-4 font-orbit-serif text-orbit-lead text-orbit-text">
          {NO_RECORD[missing](page.name)}
        </p>
        {page.doNotContact ? <p className="max-w-[640px] border-l-2 border-orbit-amber py-1 pl-4 text-[14px] text-orbit-amber">Marked do not contact on the profile. Nothing can be written to {page.firstName} from here.</p> : null}
      </header>
      <div className="pt-[clamp(20px,3vw,36px)]">
        <PersonScreen page={page} community={community} part="recommendations" />
        {children}
      </div>
      {page.classicHref ? (
        <p className="pt-8">
          <Link href={page.classicHref} prefetch={false} className={quiet}>
            Open the classic profile
          </Link>
        </p>
      ) : null}
    </div>
  );
}

function WithRecord({ page, research, tab: first, community, children }: { page: PersonPage; research: ResearchView; tab: PersonTab; community: string | null; children?: ReactNode }) {
  const [tab, setTab] = useState<PersonTab>(first);
  const ring = useMemo(() => glyph(research.fingerprint), [research.fingerprint]);
  // The header names the communities. The counts that follow them on the older page are in "At a glance" here, in Atlas's words.
  const communities = page.meta.filter((m) => !/^\d|^No /.test(m));
  const go = (next: PersonTab) => {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "summary") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  };

  return (
    <div className="flex flex-col" data-person="atlas">
      <p className="pt-[clamp(14px,2vw,26px)]">
        <Link href={withCommunity(`${ORBIT_ROOT}/people`, community)} className={quiet}>
          <span aria-hidden="true">←</span> People
        </Link>
      </p>

      <header className="flex flex-col gap-3 pb-1 pt-2">
        <PersonPhotoControl id={page.id} name={page.name} photo={page.photo} mini={null} glyph={ring} />
        <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">
          {page.name}
          {research.degrees ? <small className="pl-3 text-[0.5em] font-normal tracking-normal text-orbit-muted">{research.degrees}</small> : null}
        </h1>
        <p className="text-[15px] text-orbit-text">
          {research.roleLine ?? page.overline}
          {research.profileUrl ? (
            <>
              {" · "}
              <a href={research.profileUrl} target="_blank" rel="noopener noreferrer" className="text-orbit-blue hover:underline hover:underline-offset-4">
                UCSF profile
              </a>
            </>
          ) : null}
        </p>
        {communities.length ? <p className="text-[14px] text-orbit-muted">{communities.join(" · ")}</p> : null}
        {research.lead ? <p className="max-w-[76ch] font-orbit-serif text-orbit-lead text-orbit-text">{research.lead}</p> : null}
        <p className={small}>
          {research.sourceLine}
        </p>
        {page.doNotContact ? <p className="max-w-[640px] border-l-2 border-orbit-amber py-1 pl-4 text-[14px] text-orbit-amber">Marked do not contact on the profile. Nothing can be written to {page.firstName} from here.</p> : null}
      </header>

      <div role="tablist" aria-label="Profile" className="mt-4 flex gap-x-7 overflow-x-auto border-b border-orbit-rule">
        {PERSON_TABS.map(([id, word]) => (
          <button key={id} type="button" role="tab" id={`person-tab-${id}`} aria-selected={tab === id} aria-controls="person-panel" onClick={() => go(id)} className={cn("-mb-px inline-flex min-h-[44px] flex-none items-center border-b-2 text-[16px]", tab === id ? "border-orbit-blue font-semibold text-white" : "border-transparent text-orbit-muted hover:text-orbit-ink")}>
            {word}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="person-panel" aria-labelledby={`person-tab-${tab}`} data-tab={tab} className="pt-[clamp(20px,3vw,36px)]">
        {tab === "summary" ? <Summary research={research} go={go} /> : null}
        {tab === "research" ? <Research research={research} /> : null}
        {tab === "connections" ? <Connections research={research} /> : null}
        {tab === "papers" ? <Papers research={research} /> : null}
        {tab === "grants" ? <Grants research={research} /> : null}
        {tab === "trials" ? <Trials research={research} /> : null}
        {tab === "recommendations" ? (
          <>
            <PersonScreen page={page} community={community} part="recommendations" />
            {children}
          </>
        ) : null}
      </div>
      {page.classicHref ? (
        <p className="pt-8">
          <Link href={page.classicHref} prefetch={false} className={quiet}>
            Open the classic profile
          </Link>
        </p>
      ) : null}
    </div>
  );
}
