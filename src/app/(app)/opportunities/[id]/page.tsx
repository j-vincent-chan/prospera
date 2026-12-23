import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { EvidenceChips } from "@/components/fit/evidence-chips";
import { JudgedMark } from "@/components/fit/judged-mark";
import { TierPill } from "@/components/fit/tier-pill";
import { requireAdmin } from "@/lib/auth/require-admin";
import { loadTeamFitEngine } from "@/lib/fit/flag";
import { OpenInOutreachButton } from "@/components/outreach/open-in-outreach";
import { DocumentLinks } from "@/components/opportunities/opportunity-peek";
import { InstitutesValue } from "@/components/opportunities/institutes-value";
import { formatApplicationDocumentSize } from "@/lib/funding-opportunities/funding-opportunity-application-materials";
import { loadFundingOpportunityPeek } from "@/lib/funding-opportunities/funding-opportunity-peek";
import { loadContactStates, noticeAsideStates, noticeFitEmptyText } from "@/lib/funding-opportunities/notice-fit";
import { noticeLinkLabel } from "@/lib/funding-opportunities/notice-links";
import { VerdictStack } from "@/components/fit/verdict-stack";
import { FitStatePanel } from "@/components/fit/fit-state-card";
import { PROFILES_DEGRADED_NOTE } from "@/components/fit/verdict-list-view";
import { describeRoutingRule, dueDisplay, dueWithTime, fmtMonDY, followingDueDatesLabel, internalRoutingDate, type RoutingRule } from "@/lib/funding-opportunities/receipt-cycles";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser, getSessionWorkspace } from "@/lib/auth/session";
import { loadTrackRecord } from "@/lib/institution/awards";
import { overlayForOpportunity } from "@/lib/institution/curated";
import { hasRole } from "@/lib/institution/roles";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { LimitedOverlayPanel } from "@/components/opportunities/limited-overlay-panel";
import { cn } from "@/lib/utils/cn";
import { leadToOrbit } from "@/lib/orbit/cut-over-server";

/** D-d: the aside shows the top 3 and links the rest. */
const ASIDE_ROWS = 3;

function money(n: number | null): string {
  return n == null ? "Not stated" : `$${new Intl.NumberFormat("en-US").format(Math.round(n))} / yr`;
}

function SectionCard({ title, aside, children, className }: { title: string; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-card border border-line bg-card", className)}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <h2 className="m-0 whitespace-nowrap text-section font-semibold uppercase text-ink">{title}</h2>
        {aside ? <span className="text-meta text-ink-muted">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

function Facet({ children, tone = "default" }: { children: React.ReactNode; tone?: "default" | "excluded" }) {
  return (
    <span className={cn("inline-flex h-[22px] items-center whitespace-nowrap rounded-full px-2 text-meta", tone === "excluded" ? "bg-danger-tint text-danger-dark" : "border border-line bg-card text-ink-on-tint")}>{children}</span>
  );
}

export default async function OpportunityDetailPage({ params, searchParams }: { params: { id: string }; searchParams?: Record<string, string | string[] | undefined> }) {
  // Orbit, plan PR 11: for a team whose default is Orbit, this address leads to Orbit's page. For every other team this returns at once.
  await leadToOrbit(`/opportunities/${params.id}`, searchParams);
  const supabase = createClient();
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const contextP = getSessionWorkspace();
  const [data, context, viewerIsAdmin] = await Promise.all([
    // The acting team's fit_engine flag decides whether "Best fit in your directory" reads fit_results (PR 2.3).
    // `fit: "verdicts"` because this page draws the redesigned aside; the peek
    // panel, which shares this loader, renders a name and a sentence and takes
    // the narrow read (`LoadPeekOptions.fit`).
    contextP.then(async (c) => loadFundingOpportunityPeek(supabase, params.id, { fitEngine: await loadTeamFitEngine(supabase, c?.current?.teamId ?? null), fit: "verdicts" })),
    contextP,
    requireAdmin(supabase).then((r) => r.ok),
  ]);
  const outreachTeamId = context?.current?.teamId ?? null;
  const { data: outreachRow } = outreachTeamId
    ? await supabase.from("outreach_items").select("id").eq("team_id", outreachTeamId).eq("opportunity_id", params.id).maybeSingle()
    : { data: null };
  const outreachItemId = (outreachRow as { id?: string } | null)?.id ?? null;
  if (!data) notFound();
  // The aside's Status column is a claim ("Not contacted"), so the surface
  // looks before it makes one: one bounded read over the shown people only,
  // and none at all until this notice has an Outreach item.
  const contactStates = (data.fit.engine === "fit-v1" || data.fit.engine === "fit-v3") ? await loadContactStates(supabase, outreachItemId, data.fit.matches.slice(0, ASIDE_ROWS).map((m) => m.investigatorId)) : new Map();
  const today = isoToday();
  // fit-UX PR 5 (§3i): the aside's two states. No new read — `assessedAt` and
  // `coverage` come back with the fit rows and `updatedAt` is already here —
  // and no condition written in this file: `noticeAsideStates` is pure and is
  // tested against the loader's own fixtures, because a branch written in JSX
  // in a client tree is a branch this repo's suite cannot reach.
  // B9: `updated_at` moves on any UPDATE — `exemplars-sync` writes bookkeeping
  // columns on open NIH-like notices daily — so the banner also asks whether
  // the notice *text* moved, which `guide_html_hash` is the record of.
  const aside = noticeAsideStates(data.fit, { updatedAt: data.updatedAt, guideHtmlHash: data.guideHtmlHash, rows: ASIDE_ROWS, today });
  const mechanism = (data.activityCode ?? data.title.match(/\(([A-Z]{1,2}\d{2})[^)]*\)\s*$/)?.[1] ?? null) || null;
  const [trackRecord, overlay] = await Promise.all([
    loadTrackRecord(supabase, { mechanism, institutes: data.piBrief.nihInstitutes, today }),
    overlayForOpportunity(supabase, params.id, { today, viewerId: user.id, viewerIsCurator: hasRole(context?.profile?.institutionRoles, "curator") }),
  ]);

  const team = context?.current?.team ?? null;
  const routing: RoutingRule | null = team ? { days: team.routingDays, dayType: team.routingDayType, holidayCalendar: team.routingHolidayCalendar } : null;
  const due = dueDisplay(data.cycleFacts);
  if (data.windowReason && (data.statusBucket === "closed" || data.windowReason === "Rolling applications")) {
    due.primary = data.verifyDates ? "Check dates" : data.statusBucket === "closed" ? "Closed" : "Rolling";
    due.secondary = data.windowReason;
    due.date = null;
    due.tone = "muted";
  }
  const following = data.statusBucket === "closed" ? null : followingDueDatesLabel(data.cycleFacts);
  const nextDueIso = due.date ?? data.nextDue;
  const routingDate = routing && nextDueIso && due.tone !== "closed" && due.tone !== "muted" && due.tone !== "forecast" ? internalRoutingDate(nextDueIso, routing) : null;
  const statusVariant = data.statusBucket === "open" ? "status-open" : data.statusBucket === "forecasted" ? "status-forecasted" : "status-closed";
  const notice = data.links.primary;
  const facts: Array<[string, React.ReactNode]> = [
    ["Mechanism", data.piBrief.mechanismLabel],
    ["Award ceiling", money(data.awardCeiling)],
    ["Expected awards", data.expectedNumberOfAwards != null ? String(data.expectedNumberOfAwards) : "Not stated"],
    ["Career stage", data.piBrief.careerStageLabel],
    ["Collaboration", data.piBrief.collaborationLabel],
    ["Clinical trials", data.piBrief.clinicalTrialLabel],
    ["Human subjects", data.piBrief.humanSubjectsLabel],
    ["Institutes", <InstitutesValue key="ic" institutes={data.piBrief.nihInstitutes} source={data.piBrief.nihInstitutesSource} reason={data.piBrief.nihInstitutesReason} isNih={data.isNih} />],
  ];
  const buckets = data.tags;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <Link href="/opportunities" className="text-dense text-ink-muted hover:text-navy">← Funding Notices</Link>
        {viewerIsAdmin ? <Link href={`/opportunities/${data.id}/fit`} className="text-dense text-ink-muted hover:text-navy">Fit profile (admin) →</Link> : null}
      </div>

      <header className="flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0 max-w-[820px]">
          <div className="mb-2.5 flex items-center gap-2">
            <Pill variant={statusVariant}>{data.verifyDates ? "Check dates" : data.statusBucket === "open" ? "Open" : data.statusBucket === "forecasted" ? "Forecasted" : "Closed"}</Pill>
            <span className={cn("text-dense font-medium", due.tone === "urgent" ? "text-danger" : due.tone === "closed" || due.tone === "muted" ? "text-ink-muted" : "text-ink")}>{due.primary}</span>
            {data.postedDate ? <span className="text-dense text-ink-muted">· Posted {fmtMonDY(data.postedDate)}</span> : null}
          </div>
          <h1 className="m-0 text-[26px] font-semibold leading-[1.25] tracking-[-0.015em] text-ink">{data.title}</h1>
          <p className="mb-0 mt-2 text-body text-ink-muted">
            {data.agency}
            {data.opportunityNumber ? <> · <span className="font-mono text-dense">{data.opportunityNumber}</span></> : null}
            {data.fundingInstrument ? ` · ${data.fundingInstrument.replace(/_/g, " ")}` : ""}
            {data.piBrief.announcementLabel ? ` · ${data.piBrief.announcementLabel}` : ""}
            {data.reissueOf ? <> · <span className="text-teal">Reissue of {data.reissueOf}</span></> : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {notice ? <a href={notice.url} target="_blank" rel="noreferrer" title={`Opens on ${notice.site}`}><Button variant="secondary">{noticeLinkLabel(notice)} ↗</Button></a> : null}
          <OpenInOutreachButton opportunityId={data.id} itemId={outreachItemId} />
        </div>
      </header>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-4">
          <section className="rounded-card border border-line bg-card p-5">
            <p className="mb-2.5 mt-0 text-label font-semibold uppercase text-ink-muted">Should I pursue this?</p>
            {data.piBrief.highlights.length ? (
              <ul className="m-0 flex flex-col gap-1 pl-[18px] text-body leading-relaxed text-ink">
                {data.piBrief.highlights.slice(0, 4).map((h) => <li key={h}>{h}</li>)}
              </ul>
            ) : (
              <p className="m-0 text-body text-ink-muted">No summary facts could be extracted from this notice.</p>
            )}
            <dl className="mb-0 mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line-row pt-4 text-dense md:grid-cols-4">
              {facts.map(([k, v]) => (
                <div key={k}><dt className="text-meta text-ink-muted">{k}</dt><dd className="mb-0 mt-0.5 font-medium text-ink">{v}</dd></div>
              ))}
            </dl>
          </section>

          <SectionCard title="Summary">
            <div className="px-5 py-4"><p className="m-0 max-w-[72ch] text-body leading-[1.65] text-ink">{data.description || "No summary in the synced notice."}</p></div>
          </SectionCard>

          <SectionCard title="Application materials" aside={data.applicationMaterials.documents.length ? `${data.applicationMaterials.documents.length} attachment${data.applicationMaterials.documents.length === 1 ? "" : "s"}` : undefined}>
            <div className="flex flex-col gap-3 px-5 py-4">
              <div className="flex flex-col gap-2.5 rounded-card border border-line bg-canvas p-3">
                <div className="flex max-w-[520px] flex-wrap gap-2">
                  <Tile href={data.applicationMaterials.previewPackageUrl} title="Preview required forms" subtitle="Grants.gov package" />
                  <Tile href={data.applicationMaterials.startApplicationUrl} title="Start application" subtitle={data.applicationMaterials.startApplicationSubtitle} primary />
                </div>
                {data.applicationMaterials.assistUrl ? (
                  <p className="m-0 text-meta text-ink-muted">NIH submission: <a href={data.applicationMaterials.assistUrl} target="_blank" rel="noreferrer" className="font-medium text-teal">Open ASSIST ↗</a> · Grants.gov Workspace also accepted</p>
                ) : data.applicationMaterials.statusMessage ? (
                  <p className="m-0 text-meta text-ink-muted">{data.applicationMaterials.statusMessage}</p>
                ) : null}
              </div>
              {data.applicationMaterials.documents.length ? (
                <div className="rounded-card border border-line">
                  {data.applicationMaterials.documents.map((doc, i) => (
                    <div key={`${doc.downloadUrl}-${i}`} className={cn("flex items-center gap-3 px-3.5 py-2.5", i > 0 && "border-t border-line-row")}>
                      <span className="text-ink-muted"><FileIcon /></span>
                      <div className="min-w-0 flex-1">
                        <p className="m-0 truncate font-mono text-dense text-ink">{doc.fileName}</p>
                        <p className="mb-0 mt-px text-meta text-ink-muted">{doc.folderType ?? "Attachment"} · from {doc.downloadUrl.includes("simpler.grants.gov") ? "Simpler.Grants.gov" : "Grants.gov"}</p>
                      </div>
                      <span className="whitespace-nowrap text-meta tabular text-ink-muted">{formatApplicationDocumentSize(doc.fileSizeBytes) ?? ""}</span>
                      <DocumentLinks doc={doc} />
                    </div>
                  ))}
                </div>
              ) : null}
              <p className="m-0 text-meta leading-normal text-ink-muted">
                Narrative, biosketch and other attachments are prepared per the notice&apos;s instructions; they are not blank templates.{" "}
                {data.applicationMaterials.nihStandardFormsUrl ? <><a href={data.applicationMaterials.nihStandardFormsUrl} target="_blank" rel="noreferrer" className="font-medium text-teal">NIH standard forms ↗</a> · </> : null}
                {data.links.announcement ? <><a href={data.links.announcement.url} target="_blank" rel="noreferrer" className="font-medium text-teal">Full announcement on {data.links.announcement.site} ↗</a>{data.links.listing ? " · " : ""}</> : null}
                {data.links.listing ? <a href={data.links.listing.url} target="_blank" rel="noreferrer" className="font-medium text-teal">Listing on {data.links.listing.site} ↗</a> : null}
                {!data.links.announcement && !data.links.listing && notice ? <a href={notice.url} target="_blank" rel="noreferrer" className="font-medium text-teal">Full notice on agency site ↗</a> : null}
              </p>
            </div>
          </SectionCard>

          <SectionCard title="Prior awardees in your directory">
            {data.similarAwardees.length === 0 ? (
              <div className="px-5 py-4 text-dense text-ink-muted">No prior awards under this activity code in your directory.</div>
            ) : (
              data.similarAwardees.slice(0, 5).map((a, i) => (
                <div key={`${a.investigatorId}-${a.projectNum}`} className={cn("flex justify-between gap-4 px-5 py-3.5", i > 0 && "border-t border-line-row")}>
                  <div className="min-w-0">
                    <Link href={`/investigators/${a.investigatorId}`} className="text-body font-medium text-ink hover:text-teal">{a.fullName}</Link>
                    <p className="mb-0 mt-0.5 text-meta text-ink-muted">{a.department ?? "—"}</p>
                    <p className="mb-0 mt-1.5 text-dense"><span className="font-mono text-meta">{a.projectNum}</span> · {a.projectTitle}{a.icName ? ` · ${a.icName}` : ""}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <Pill variant={a.grantActivityCode === a.opportunityActivityCode ? "status-open" : "tag"}>{a.grantActivityCode === a.opportunityActivityCode ? "Same mechanism" : "Related"}</Pill>
                    <p className="mb-0 mt-1 text-meta text-ink-muted">FY {a.fiscalYear}</p>
                  </div>
                </div>
              ))
            )}
          </SectionCard>
        </div>

        <aside className="flex flex-col gap-4">
          {/* fit-UX PR 3 (D-d): the aside stays an aside — the top 3 rows in the
              stacked variant, captioned Status rather than Deadline, and a link to
              the rest. The legacy engine keeps the tier-pill list it had.

              fit-UX PR 5: §3i's two notice-facing states. Both are chosen by the
              pure selectors in `lib/fit/surface-states.ts` from what the loader
              read — the newest `fit_results.computed_at` behind the shown rows
              against this notice's own `updated_at`, and the two directory head
              counts — and this page writes neither sentence. `asideState` is
              drawn in place of the rows (until "Show the 3 anyway"); the banner
              sits above whichever of the two is showing, and carries no
              Reassess here because nothing on this page re-runs the sweep. */}
          <SectionCard title="Suggested recipients" aside={aside.when ? <span className="text-meta text-ink-muted">{aside.when}</span> : <span className="inline-flex h-[22px] items-center rounded-full bg-teal-tint px-2 text-micro font-semibold text-teal">Best fit</span>}>
            {data.fit.engine==="fit-v3" && <Link className="block px-5 py-3 text-dense text-teal hover:underline" href={`/team/fit-review/eligibility?opportunity=${params.id}`}>All assessments and eligibility →</Link>}
            {data.fit.matches.length === 0 ? (
              aside.state ? (
                <FitStatePanel state={aside.state} />
              ) : (
                <div className="px-5 py-3 text-dense leading-normal text-ink-muted">{noticeFitEmptyText(data.fit)}</div>
              )
            ) : (data.fit.engine === "fit-v1" || data.fit.engine === "fit-v3") ? (
              <VerdictStack
                opportunityId={data.id}
                itemId={outreachItemId}
                banner={aside.banner}
                state={aside.state}
                rows={data.fit.matches.slice(0, ASIDE_ROWS).flatMap((m) =>
                  // `verdicts` is null only under the summary read, which this
                  // page does not ask for; a row without one has nothing this
                  // component renders.
                  m.verdicts
                    ? [{
                        id: m.investigatorId,
                        verdicts: m.verdicts,
                        title: m.fullName,
                        href: `/investigators/${m.investigatorId}`,
                        meta: m.meta,
                        due: contactStates.get(m.investigatorId) ?? null,
                        disclosure: m.disclosure ? { why: m.disclosure.why, gaps: m.disclosure.gaps, items: m.disclosure.items } : undefined,
                      }]
                    : []
                )}
              />
            ) : (
              data.fit.matches.slice(0, ASIDE_ROWS).map((m, i) => (
                <div key={m.investigatorId} className={cn("flex items-start justify-between gap-3 px-5 py-3", i > 0 && "border-t border-line-row")}>
                  <div className="min-w-0">
                    <Link href={`/investigators/${m.investigatorId}`} className="text-body font-medium text-ink hover:text-teal">{m.fullName}</Link>
                    <p className="m-0 text-meta text-ink-muted">{m.department ?? "—"}</p>
                    {m.lead ? <p className="mb-0 mt-1 text-dense font-medium leading-normal text-ink">{m.lead}</p> : null}
                    <p className="mb-0 mt-1 text-meta leading-normal text-ink-muted">{m.rationale.text}</p>
                    <EvidenceChips items={m.rationale.evidence} prefix={m.rationale.fallback === "profile" ? "Behind the paradigm match:" : "Evidence:"} />
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <TierPill tier={m.tier} engine={data.fit.engine} className="mt-0.5" />
                    <JudgedMark judged={m.judged} />
                  </div>
                </div>
              ))
            )}
            <div className="flex flex-col gap-2 border-t border-line-row px-5 py-3">
              {data.fit.total > ASIDE_ROWS && outreachItemId ? (
                <Link href={`/outreach?item=${outreachItemId}`} className="text-dense font-medium text-teal hover:text-navy">See all {data.fit.total} in Outreach →</Link>
              ) : null}
              <OpenInOutreachButton opportunityId={data.id} itemId={outreachItemId} label="Review in Outreach" size={32} className="w-full" />
              <p className="m-0 text-meta leading-normal text-ink-muted">
                {data.fit.engine === "fit-v3" ? "Fit-v3 · assessed candidates only · unassessed pairs are unrated. " : data.fit.engine === "fit-v1" ? "Fit · paradigm, design and topic · refreshed nightly · from your directory only. " : "From your directory only. "}
                The Outreach workspace ranks everyone with tiers and evidence; nothing is contacted until you decide.
                {/* Said once, not per row: without it a failed profile read is
                    indistinguishable from three people who happen to have no
                    profile on file. */}
                {data.fit.profilesDegraded ? ` The ${PROFILES_DEGRADED_NOTE}.` : ""}
              </p>
            </div>
          </SectionCard>

          {overlay ? <LimitedOverlayPanel row={overlay} viewerIsCurator={hasRole(context?.profile?.institutionRoles, "curator")} /> : null}

          <SectionCard title="UCSF track record" aside={trackRecord.osrVerified ? <Pill variant="trust-osr">OSR-verified</Pill> : <Pill variant="trust-synced">Public · RePORTER</Pill>}>
            <div className="flex flex-col gap-3 px-5 py-3.5">
              {trackRecord.empty ? (
                <p className="m-0 text-dense leading-normal text-ink-muted">{trackRecord.empty}</p>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="m-0 text-meta text-ink-muted">{trackRecord.scope}</p>
                    <p className="mb-0 mt-0.5 text-[20px] font-semibold tabular-nums tracking-[-0.02em] text-ink">{trackRecord.rate ? trackRecord.rate.value : trackRecord.fundedCount}</p>
                    <p className="m-0 text-meta text-ink-muted">{trackRecord.rate ? trackRecord.rate.sub : `funded award${trackRecord.fundedCount === 1 ? "" : "s"} · rate needs OSR declines`}</p>
                  </div>
                  <div>
                    <p className="m-0 text-meta text-ink-muted">NIH-wide, same period</p>
                    <p className="mb-0 mt-0.5 text-[20px] font-semibold tabular-nums tracking-[-0.02em] text-ink-body">{trackRecord.reference ? trackRecord.reference.value : "—"}</p>
                    <p className="m-0 text-meta text-ink-muted">{trackRecord.reference ? trackRecord.reference.sub : "reference rate not on file"}</p>
                  </div>
                </div>
              )}
              {trackRecord.examples.length ? (
                <div>
                  <p className="mb-1.5 text-meta text-ink-muted">Funded UCSF examples under this family</p>
                  {trackRecord.examples.map((ex) => (
                    <Link key={ex.id} href={ex.href} className="mt-1 block truncate text-dense font-medium text-ink first:mt-0 hover:text-teal">{ex.title} · {ex.who}{ex.period ? ` · ${ex.period}` : ""}</Link>
                  ))}
                </div>
              ) : null}
              <p className="m-0 text-meta leading-normal text-ink-muted">
                {trackRecord.libraryLine ? <>{trackRecord.libraryLine} in the <Link href={trackRecord.libraryHref} className="text-teal hover:text-navy">proposal library</Link>. </> : mechanism ? <>No library examples under {mechanism} yet. </> : null}
                Declines are counted, never named.
                {trackRecord.fundedCount ? <> <Link href={trackRecord.awardsHref} className="text-teal hover:text-navy">All UCSF awards →</Link></> : null}
              </p>
            </div>
          </SectionCard>

          <SectionCard title="Opportunity profile" aside="Extracted from the notice · v1">
            <div className="flex flex-col gap-2.5 px-5 py-3.5">
              {([
                ["Scientific topics", buckets.research_focal_areas],
                ["Disease · population", buckets.disease_areas],
                ["Methods", buckets.technical_expertise],
              ] as Array<[string, string[]]>).map(([label, tags]) => (
                <div key={label}>
                  <p className="mb-1.5 mt-0 text-meta text-ink-muted">{label}</p>
                  <div className="flex flex-wrap gap-1">{tags.length ? tags.slice(0, 8).map((t) => <Facet key={t}>{t}</Facet>) : <span className="text-meta text-ink-muted">—</span>}</div>
                </div>
              ))}
              <div>
                <p className="mb-1.5 mt-0 text-meta text-ink-muted">Mechanism · eligibility</p>
                <div className="flex flex-wrap gap-1">
                  <Facet>{data.piBrief.mechanismLabel}{data.awardCeiling != null ? ` · ${money(data.awardCeiling).replace(" / yr", " direct / yr")}` : ""}</Facet>
                  <Facet>{data.piBrief.careerStageLabel}</Facet>
                </div>
              </div>
              {data.piBrief.clinicalTrialLabel.toLowerCase().includes("not allowed") ? (
                <div>
                  <p className="mb-1.5 mt-0 text-meta text-ink-muted">Excluded · nonresponsive</p>
                  <div className="flex flex-wrap gap-1"><Facet tone="excluded">not: clinical trials</Facet></div>
                </div>
              ) : null}
              <p className="mb-0 mt-0.5 text-meta leading-normal text-ink-muted">Facets are extracted from the notice text. Edit the profile in Outreach to re-rank suggestions.</p>
            </div>
          </SectionCard>

          <section className="flex flex-col gap-2 rounded-card border border-line bg-card px-5 py-4">
            <h2 className="m-0 text-section font-semibold uppercase text-ink">Key dates</h2>
            {([
              ["Posted", data.postedDate ? fmtMonDY(data.postedDate) : "—", ""],
              ["Letter of intent", data.loiDue ? fmtMonDY(data.loiDue) : data.loiNote ?? "Not required", ""],
              ["Application due", nextDueIso && due.tone !== "muted" ? dueWithTime(nextDueIso, data.isNih) : due.primary, due.tone === "urgent" ? "text-danger font-medium" : ""],
              ["Following due dates", following ?? "—", ""],
              ["Earliest start", data.earliestStart ?? "—", ""],
              ["Internal OSR routing", routingDate ? fmtMonDY(routingDate) : "—", routingDate ? "text-warning font-medium" : ""],
              ["Expiration", data.expirationDate ? fmtMonDY(data.expirationDate) : data.isNih && data.closeDate ? fmtMonDY(data.closeDate) : "—", ""],
              ["Last updated", data.updatedAt ? fmtMonDY(data.updatedAt.slice(0, 10)) : "—", ""],
            ] as Array<[string, string, string]>).map(([k, v, cls]) => (
              <div key={k} className="flex justify-between gap-3 text-dense"><span className="text-ink-muted">{k}</span><span className={cn("text-right", cls)}>{v}</span></div>
            ))}
            <p className="mb-0 mt-1.5 text-meta leading-normal text-ink-muted">
              Source: {data.cycleFacts.cyclesSource === "nih_guide" ? "NIH Guide" : "Simpler.Grants.gov"}{data.guideFetchedAt ? ` · checked ${fmtMonDY(data.guideFetchedAt.slice(0, 10))}` : ""}.
              {routing ? ` Internal date follows your team's routing rule (${describeRoutingRule(routing)}).` : ""}
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Tile({ href, title, subtitle, primary }: { href: string | null; title: string; subtitle: string; primary?: boolean }) {
  const cls = cn("flex min-w-0 flex-1 items-center gap-2.5 rounded-tile border px-3 py-2.5", primary ? "border-navy bg-navy text-white hover:bg-navy-hover" : "border-line-control bg-card text-ink hover:border-teal", !href && "cursor-not-allowed opacity-50");
  const inner = (
    <>
      <span className={cn("inline-flex shrink-0", primary ? "text-white" : "text-teal")}>{primary ? <ArrowIcon /> : <FileIcon />}</span>
      <span className="min-w-0"><span className="block whitespace-nowrap text-dense font-medium">{title}</span><span className={cn("block whitespace-nowrap text-meta", primary ? "text-white/75" : "text-ink-muted")}>{subtitle}</span></span>
    </>
  );
  return href ? <a href={href} target="_blank" rel="noreferrer" className={cls}>{inner}</a> : <span className={cls}>{inner}</span>;
}
function FileIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5z" /><path d="M14 2v6h6" /></svg>;
}
function ArrowIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7 17 17 7M8 7h9v9" /></svg>;
}
