"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { saveSelfDeclaredAction } from "@/app/actions/investigator-actions";
import {
  acceptInvitationAction,
  cancelAccessRequestAction,
  createTeamAction,
  declineInvitationAction,
  findSimilarTeamsAction,
  requestToJoinAction,
  sendInvitationsAction,
} from "@/app/actions/team-actions";
import { EntryHeading } from "@/components/entry/entry-frame";
import { area, chip, field, label, note, overline, panel, primaryRow, quiet, secondaryRow, strong, textLink, tick, tile } from "@/components/entry/styles";
import { SelfDeclaredFields } from "@/components/investigators/self-declared-fields";
import { useOrbitToast } from "@/components/orbit/orbit-toast";
import { selfDeclaredFormToInput, type SelfDeclaredFormValue } from "@/lib/fit/self-declared";
import { ORCID_PROBLEM, parseOrcid } from "@/lib/investigators/orcid";
import { inviteLinkUrl } from "@/lib/team/urls";
import { fmtShort } from "@/lib/team/format";
import { ROLE_LABEL, slugify, teamInitials, type AccessRequestRow, type DiscoverableTeam, type InvitationRow, type TeamRole } from "@/lib/team/types";
import { cn } from "@/lib/utils/cn";
import { useSubmitTransition } from "@/lib/hooks/use-submit-transition";

export type OnboardingStep = "chooser" | "create" | "invite" | "research" | "waiting" | "invited";

type LandedTeam = { id: string; name: string; slug: string; role: TeamRole; inviteToken: string | null };

/** The viewer's own directory record (matched by email) for the "How do you do research?" step; null hides the step. */
export type SelfInvestigator = { id: string; fullName: string; orcid: string; research: SelfDeclaredFormValue };

/**
 * Drawn in the dark entry frame (`components/entry`), in Orbit's colors and
 * controls, like the sign-in and invitation pages before it. What each step
 * does is the same as when the page was light.
 */

/** A block divided into rows: a head, then one row per team. */
const listPanel = cn(panel, "overflow-hidden");
const rowPad = "px-[clamp(16px,2.4vw,24px)]";
/** A team's row: its initials, its name and a line about it, then what can be done. On a phone the last drops under the first two. */
const teamRow = cn(rowPad, "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 border-t border-orbit-rule py-4 max-sm:grid-cols-[auto_minmax(0,1fr)]");
const teamRowEnd = "max-sm:col-span-2";
const rowTitle = "text-[16px] font-semibold leading-snug text-orbit-ink";
const rowNote = "mt-0.5 text-[13.5px] leading-normal text-orbit-muted";
/** A block that is one sentence and one button. */
const offer = cn(panel, rowPad, "flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-5");
/** The last line of a step: what is skipped or explained on the left, the way on at the right. */
const foot = "flex flex-wrap items-center justify-between gap-x-6 gap-y-3";

function TeamTile({ name: teamName }: { name: string }) {
  return (
    <span aria-hidden className={tile}>
      {teamInitials(teamName)}
    </span>
  );
}

/** A choice with a title and a line under it, in a box that lights when it is the one chosen. */
function Choice({ checked, onChange, title, suffix, description }: { checked: boolean; onChange: () => void; title: ReactNode; suffix?: string; description: string }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3 rounded-[9px] border px-3.5 py-3", checked ? "border-orbit-blue bg-orbit-blue/10" : "border-orbit-line")}>
      <input type="radio" name="disc" checked={checked} onChange={onChange} className={cn(tick, "mt-0.5")} />
      <span>
        <span className="block text-[15px] font-semibold text-orbit-ink">
          {title}
          {suffix ? <span className="font-normal text-orbit-muted"> {suffix}</span> : null}
        </span>
        <span className="block text-[13.5px] leading-normal text-orbit-muted">{description}</span>
      </span>
    </label>
  );
}

export function OnboardingClient({
  viewer,
  initialStep,
  discoverable,
  requests,
  invitations,
  hasTeam,
  landedTeam,
  catalogCount,
  selfInvestigator,
}: {
  viewer: { firstName: string; email: string | null; domain: string };
  initialStep: OnboardingStep;
  discoverable: DiscoverableTeam[];
  requests: AccessRequestRow[];
  invitations: InvitationRow[];
  hasTeam: boolean;
  landedTeam: LandedTeam | null;
  catalogCount: number;
  selfInvestigator: SelfInvestigator | null;
}) {
  const router = useRouter();
  const toast = useOrbitToast();
  const [pending, startTransition] = useSubmitTransition();
  const [step, setStep] = useState<OnboardingStep>(initialStep);
  const [created, setCreated] = useState<LandedTeam | null>(landedTeam && landedTeam.role === "owner" ? landedTeam : null);
  const [landed, setLanded] = useState<LandedTeam | null>(landedTeam);
  const [viaInvite, setViaInvite] = useState(Boolean(landedTeam && landedTeam.role !== "owner"));
  const [query, setQuery] = useState("");
  const [requestedTeamIds, setRequestedTeamIds] = useState<Set<string>>(new Set(requests.map((r) => r.teamId)));
  // People who are also in the investigator directory get one more step before landing.
  const total = selfInvestigator ? 4 : 3;
  const afterTeam = () => setStep(selfInvestigator ? "research" : "invited");

  useEffect(() => {
    setRequestedTeamIds(new Set(requests.map((r) => r.teamId)));
  }, [requests]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return discoverable;
    return discoverable.filter((t) => `${t.name} ${t.description ?? ""}`.toLowerCase().includes(q));
  }, [discoverable, query]);

  const request = (team: DiscoverableTeam) =>
    startTransition(async () => {
      const result = await requestToJoinAction({ teamId: team.id });
      if (!result.ok) return toast({ tone: "error", message: result.error });
      setRequestedTeamIds((s) => new Set(s).add(team.id));
      toast({ message: `Request sent to ${team.name} · the owner has been notified` });
      router.refresh();
    });

  const cancel = (teamId: string, teamName: string) => {
    const req = requests.find((r) => r.teamId === teamId && r.status === "pending");
    if (!req) return;
    startTransition(async () => {
      const result = await cancelAccessRequestAction({ requestId: req.id });
      if (!result.ok) return toast({ tone: "error", message: result.error });
      setRequestedTeamIds((s) => {
        const next = new Set(s);
        next.delete(teamId);
        return next;
      });
      toast({ message: `Request to ${teamName} cancelled` });
      router.refresh();
    });
  };

  const pendingRequests = requests.filter((r) => r.status === "pending");
  const hasPending = pendingRequests.length > 0 || invitations.length > 0;

  return (
    <div className="flex w-full max-w-[640px] flex-col gap-6">
      {step === "chooser" ? (
        <>
          <EntryHeading
            title={<>Welcome, {viewer.firstName}</>}
            lead="Prospera work lives in team workspaces. Join the team you work with, or start a new one. Someone who invited you? Open the link in their email and you&apos;ll land straight in the workspace."
          />

          <section className={listPanel}>
            <div className={cn(rowPad, "flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-4")}>
              <h2 className={cn(overline, "text-orbit-text")}>Teams at {viewer.domain} you can request to join</h2>
              <span className="text-[13px] text-orbit-muted">Only teams that chose to be discoverable</span>
            </div>
            <div className={cn(rowPad, "border-t border-orbit-rule py-4")}>
              <input type="search" aria-label="Search teams" placeholder="Search teams by name or department…" value={query} onChange={(e) => setQuery(e.target.value)} className={field} />
            </div>
            {filtered.length === 0 ? (
              <div className={cn(rowPad, "border-t border-orbit-rule py-7 text-center text-[14.5px] text-orbit-muted")}>{discoverable.length === 0 ? "No discoverable teams yet." : "No teams match that search."}</div>
            ) : null}
            {filtered.map((t) => {
              const requested = requestedTeamIds.has(t.id);
              return (
                <div key={t.id} className={teamRow}>
                  <TeamTile name={t.name} />
                  <div>
                    <p className={rowTitle}>{t.name}</p>
                    <p className={rowNote}>
                      {t.memberCount} member{t.memberCount === 1 ? "" : "s"}
                      {t.ownerName ? ` · owner ${t.ownerName}` : ""}
                      {t.description ? ` · ${t.description}` : ""}
                    </p>
                  </div>
                  {requested ? (
                    <span className={cn(teamRowEnd, "inline-flex items-center gap-3 whitespace-nowrap text-[13.5px] text-orbit-muted")}>
                      Requested · waiting
                      <button type="button" onClick={() => cancel(t.id, t.name)} disabled={pending} className={cn(textLink, "inline-flex min-h-[44px] items-center disabled:cursor-not-allowed disabled:opacity-45")}>
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => request(t)} disabled={pending} className={cn(primaryRow, teamRowEnd)}>
                      Request to join
                    </button>
                  )}
                </div>
              );
            })}
            <p className={cn(rowPad, "border-t border-orbit-rule py-4 text-[13.5px] leading-normal text-orbit-muted")}>Don&apos;t see your team? It may be invite-only. Ask a team owner to invite you by email, or create a new team below.</p>
          </section>

          <section className={offer}>
            <div className="flex-1 basis-[260px]">
              <p className={rowTitle}>Start a new team</p>
              <p className={rowNote}>You become the owner, invite colleagues, and set up monitored communities and investigators.</p>
            </div>
            <button type="button" onClick={() => setStep("create")} className={secondaryRow}>
              Create a team
            </button>
          </section>

          {hasPending ? (
            <div className="flex justify-end">
              <button type="button" onClick={() => setStep("waiting")} className={primaryRow}>
                Continue
              </button>
            </div>
          ) : hasTeam ? (
            <div className="flex justify-end">
              <Link href="/review" className={secondaryRow}>
                Back to Discover
              </Link>
            </div>
          ) : null}
        </>
      ) : null}

      {step === "create" ? (
        <CreateStep
          domain={viewer.domain}
          total={total}
          onBack={() => setStep("chooser")}
          onCreated={(team) => {
            setCreated(team);
            setLanded(team);
            setViaInvite(false);
            setStep("invite");
          }}
        />
      ) : null}

      {step === "invite" && created ? (
        <InviteStep
          team={created}
          total={total}
          onBack={() => setStep("create")}
          onDone={() => {
            afterTeam();
            router.refresh();
          }}
        />
      ) : null}

      {step === "waiting" ? (
        <WaitingStep
          requests={pendingRequests}
          invitations={invitations}
          catalogCount={catalogCount}
          onChooser={() => setStep("chooser")}
          onAccepted={(team) => {
            setLanded(team);
            setViaInvite(true);
            afterTeam();
          }}
        />
      ) : null}

      {step === "research" ? (
        selfInvestigator ? (
          <ResearchStep
            investigator={selfInvestigator}
            numbered={Boolean(created) && !viaInvite}
            total={total}
            onDone={() => {
              if (landed) setStep("invited");
              else router.push("/review");
              router.refresh();
            }}
          />
        ) : (
          <NotInDirectoryStep />
        )
      ) : null}

      {step === "invited" && landed ? <LandedStep team={landed} viaInvite={viaInvite && !created} total={total} /> : null}
    </div>
  );
}

function CreateStep({
  domain,
  total,
  onBack,
  onCreated,
}: {
  domain: string;
  total: number;
  onBack: () => void;
  onCreated: (team: LandedTeam) => void;
}) {
  const nameId = useId();
  const descriptionId = useId();
  const [pending, startTransition] = useSubmitTransition();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [discoverability, setDiscoverability] = useState<"invite_only" | "domain">("invite_only");
  const [similar, setSimilar] = useState<Array<{ id: string; name: string; memberCount: number; discoverable: boolean }>>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = name.trim();
    if (trimmed.length < 4) {
      setSimilar([]);
      return;
    }
    const handle = setTimeout(async () => {
      const result = await findSimilarTeamsAction({ name: trimmed });
      if (result.ok) setSimilar(result.teams);
    }, 350);
    return () => clearTimeout(handle);
  }, [name]);

  const slug = slugify(name) || "your-team";

  const submit = () =>
    startTransition(async () => {
      setError(null);
      const result = await createTeamAction({ name, description, discoverability });
      if (!result.ok) return setError(result.error);
      onCreated({ id: result.teamId, name: name.trim(), slug: result.slug, role: "owner", inviteToken: result.inviteToken });
    });

  return (
    <>
      <button type="button" onClick={onBack} className={cn(quiet, "-mb-3 self-start")}>
        ← Back
      </button>
      <EntryHeading eyebrow={`Step 1 of ${total} · Team details`} title="Create a team" />
      <section className={cn(panel, "flex flex-col gap-5 p-[clamp(18px,2.4vw,28px)]")}>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={nameId} className={label}>
            Team name
          </label>
          <input
            id={nameId}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Pediatrics Research Development"
            aria-invalid={error ? true : undefined}
            aria-describedby={`${nameId}-note`}
            className={cn(field, error && "border-orbit-red")}
          />
          <p id={`${nameId}-note`} role={error ? "alert" : undefined} className={cn(note, error && "text-orbit-red")}>
            {error ?? (
              <>
                Workspace address: <span className="font-orbit-mono text-orbit-text [overflow-wrap:anywhere]">prospera.ucsf.edu/t/{slug}</span>
              </>
            )}
          </p>
        </div>
        {similar.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-[9px] border border-orbit-amber/40 bg-orbit-amber/10 px-4 py-3 text-[14.5px] leading-normal text-orbit-text">
            <span className="flex-1 basis-[240px]">
              A similar team already exists at {domain}: <span className={strong}>{similar[0].name}</span> ({similar[0].memberCount} member{similar[0].memberCount === 1 ? "" : "s"}). Duplicate teams split the same work.
            </span>
            {similar[0].discoverable ? (
              <button type="button" onClick={onBack} className={secondaryRow}>
                Request to join instead
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={descriptionId} className={label}>
            Description <span className="font-normal text-orbit-muted">(shown to people who find the team)</span>
          </label>
          <textarea
            id={descriptionId}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Research development for the Department of Pediatrics: funding scans, PI matching and outreach."
            className={area}
          />
        </div>
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className={cn(label, "mb-2")}>Who can find this team</legend>
          <Choice checked={discoverability === "invite_only"} onChange={() => setDiscoverability("invite_only")} title="Invite only" suffix="· recommended" description="Hidden from search. People join through your invitations." />
          <Choice
            checked={discoverability === "domain"}
            onChange={() => setDiscoverability("domain")}
            title={`Anyone at ${domain} can find and request to join`}
            description={`You approve every request. Nobody outside ${domain} can see the team.`}
          />
        </fieldset>
      </section>
      <div className={foot}>
        <span className={cn(note, "flex-1 basis-[260px]")}>Next: invite members, then import communities and investigators. Both can be skipped.</span>
        <button type="button" onClick={submit} disabled={pending || name.trim().length < 3} className={primaryRow}>
          {pending ? "Creating…" : "Create team"}
        </button>
      </div>
    </>
  );
}

function InviteStep({ team, total, onBack, onDone }: { team: LandedTeam; total: number; onBack: () => void; onDone: () => void }) {
  const toast = useOrbitToast();
  const [pending, startTransition] = useSubmitTransition();
  const emailsId = useId();
  const [emailsText, setEmailsText] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const emails = useMemo(() => Array.from(new Set(emailsText.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))), [emailsText]);
  const link = team.inviteToken ? inviteLinkUrl(team.slug, team.inviteToken) : null;

  const send = () =>
    startTransition(async () => {
      const result = await sendInvitationsAction({ teamId: team.id, emails, role });
      if (!result.ok) return toast({ tone: "error", message: result.error });
      const skipped = result.skipped.length ? ` · ${result.skipped.length} skipped` : "";
      toast({ message: `Sent ${result.sent} invitation${result.sent === 1 ? "" : "s"}${skipped}` });
      if (result.warnings[0]) toast({ tone: "error", message: result.warnings[0] });
      onDone();
    });

  return (
    <>
      <EntryHeading eyebrow={`Step 2 of ${total} · Invite members`} title={<>{team.name} is ready</>} lead="You&apos;re the owner. Invited people sign in with UCSF MyAccess and land directly in the workspace; no approval step." />
      <section className={cn(panel, "flex flex-col gap-5 p-[clamp(18px,2.4vw,28px)]")}>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={emailsId} className={label}>
            Email addresses
          </label>
          <textarea id={emailsId} aria-describedby={`${emailsId}-note`} value={emailsText} onChange={(e) => setEmailsText(e.target.value)} className={area} placeholder="jordan.kim@ucsf.edu, alex.romero@ucsf.edu" />
          <p id={`${emailsId}-note`} className={note}>
            Paste a list; commas, spaces or new lines all work. Invitations expire after 30 days.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <label htmlFor="invite-role" className={label}>
            Invite as
          </label>
          <select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as "member" | "admin")} className={cn(field, "max-w-full cursor-pointer font-medium sm:w-auto")}>
            <option value="member">Member — triage, edit, send outreach</option>
            <option value="admin">Admin — also manage members and settings</option>
          </select>
        </div>
        {link ? (
          <div className="rounded-[9px] border border-orbit-rule bg-orbit-ground px-4 py-3 text-[14px] leading-[1.55] text-orbit-text">
            Or share an invite link: <span className="font-orbit-mono text-[13px] text-orbit-ink [overflow-wrap:anywhere]">{link}</span> · people at ucsf.edu who open it become a pending request you approve · expires in 7 days ·{" "}
            <button type="button" className={textLink} onClick={() => navigator.clipboard.writeText(link).then(() => toast({ message: "Invite link copied" }))}>
              Copy
            </button>
          </div>
        ) : null}
      </section>
      <div className={foot}>
        <button type="button" onClick={onDone} className={quiet}>
          Skip for now
        </button>
        <div className="flex flex-wrap gap-2.5">
          <button type="button" onClick={onBack} className={secondaryRow}>
            Back
          </button>
          <button type="button" onClick={send} disabled={pending || emails.length === 0} className={primaryRow}>
            {pending ? "Sending…" : `Send ${emails.length || ""} invitation${emails.length === 1 ? "" : "s"}`.replace("  ", " ")}
          </button>
        </div>
      </div>
    </>
  );
}

function WaitingStep({
  requests,
  invitations,
  catalogCount,
  onChooser,
  onAccepted,
}: {
  requests: AccessRequestRow[];
  invitations: InvitationRow[];
  catalogCount: number;
  onChooser: () => void;
  onAccepted: (team: LandedTeam) => void;
}) {
  const router = useRouter();
  const toast = useOrbitToast();
  const [pending, startTransition] = useSubmitTransition();
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  const cancel = (r: AccessRequestRow) =>
    startTransition(async () => {
      const result = await cancelAccessRequestAction({ requestId: r.id });
      if (!result.ok) return toast({ tone: "error", message: result.error });
      setHidden((s) => new Set(s).add(r.id));
      toast({ message: `Request to ${r.teamName} cancelled` });
      router.refresh();
    });
  const accept = (i: InvitationRow) =>
    startTransition(async () => {
      const result = await acceptInvitationAction({ invitationId: i.id });
      if (!result.ok) return toast({ tone: "error", message: result.error });
      onAccepted({ id: result.teamId, name: result.teamName, slug: "", role: i.role, inviteToken: null });
      router.refresh();
    });
  const decline = (i: InvitationRow) =>
    startTransition(async () => {
      const result = await declineInvitationAction({ invitationId: i.id });
      if (!result.ok) return toast({ tone: "error", message: result.error });
      setHidden((s) => new Set(s).add(i.id));
      toast({ message: "Invitation declined" });
      router.refresh();
    });

  const rows = [
    ...requests.filter((r) => !hidden.has(r.id)).map((r) => ({ kind: "request" as const, r })),
    ...invitations.filter((i) => !hidden.has(i.id)).map((i) => ({ kind: "invite" as const, i })),
  ];

  return (
    <>
      <EntryHeading
        title="Waiting for approval"
        lead="A team owner has to approve your request before you can see the team&apos;s shared work. You&apos;ll get an email when they do. Meanwhile, the funding catalog is open to you."
      />
      <section className={listPanel}>
        <div className={cn(rowPad, "py-4")}>
          <h2 className={cn(overline, "text-orbit-text")}>Your requests and invitations</h2>
        </div>
        {rows.map((row) =>
          row.kind === "request" ? (
            <div key={row.r.id} className={teamRow}>
              <TeamTile name={row.r.teamName} />
              <div>
                <p className={cn(rowTitle, "flex flex-wrap items-center gap-x-2.5 gap-y-1")}>
                  {row.r.teamName} <span className={cn(chip, "border-orbit-amber/60 text-orbit-amber")}>Request pending</span>
                </p>
                <p className={rowNote}>Requested {fmtShort(row.r.requestedAt)} · waiting for a team owner</p>
              </div>
              <button type="button" onClick={() => cancel(row.r)} disabled={pending} className={cn(secondaryRow, teamRowEnd)}>
                Cancel request
              </button>
            </div>
          ) : (
            <div key={row.i.id} className={teamRow}>
              <TeamTile name={row.i.teamName} />
              <div>
                <p className={cn(rowTitle, "flex flex-wrap items-center gap-x-2.5 gap-y-1")}>
                  {row.i.teamName} <span className={cn(chip, "border-orbit-blue/60 text-orbit-blue")}>Invitation</span>
                </p>
                <p className={rowNote}>
                  Invited by {row.i.invitedByName ?? "a team owner"} · {fmtShort(row.i.createdAt)} · as {ROLE_LABEL[row.i.role]} · expires {fmtShort(row.i.expiresAt)}
                </p>
              </div>
              <div className={cn(teamRowEnd, "flex gap-2.5")}>
                <button type="button" onClick={() => accept(row.i)} disabled={pending} className={cn(primaryRow, "max-sm:flex-1")}>
                  Accept
                </button>
                <button type="button" onClick={() => decline(row.i)} disabled={pending} className={cn(secondaryRow, "max-sm:flex-1")}>
                  Decline
                </button>
              </div>
            </div>
          ),
        )}
        {rows.length === 0 ? (
          <div className={cn(rowPad, "border-t border-orbit-rule py-7 text-center text-[14.5px] text-orbit-muted")}>
            Nothing pending.{" "}
            <button type="button" onClick={onChooser} className={textLink}>
              Find or create a team
            </button>
          </div>
        ) : null}
      </section>
      <section className={offer}>
        <div className="flex-1 basis-[260px]">
          <p className={rowTitle}>Browse the funding catalog</p>
          <p className={rowNote}>{catalogCount.toLocaleString()} notices from Simpler.Grants.gov, read-only. Saving, tagging and outreach unlock when you join a team.</p>
        </div>
        <Link href="/opportunities" className={secondaryRow}>
          Open catalog
        </Link>
      </section>
      <div className={cn(foot, "text-[13.5px] text-orbit-muted")}>
        <span>Requests expire after 30 days. One open request per team.</span>
        <button type="button" onClick={onChooser} className={cn(textLink, "inline-flex min-h-[44px] items-center")}>
          Request another team or create one
        </button>
      </div>
    </>
  );
}

function LandedStep({ team, viaInvite, total }: { team: LandedTeam; viaInvite: boolean; total: number }) {
  const orientation = viaInvite
    ? [
        { n: "1", title: "Communities the team monitors", detail: "Suggestions and routing depend on the communities the team monitors.", cta: "See communities", href: "/communities" },
        { n: "2", title: "What's in play right now", detail: "Opportunities in outreach, next actions and PIs waiting for a follow-up.", cta: "Open Outreach", href: "/outreach" },
        { n: "3", title: "Your assignments", detail: "Nothing assigned to you yet. Owners and admins can assign items to you from any opportunity.", cta: "Open Outreach", href: "/outreach" },
      ]
    : [
        { n: "1", title: "Add the communities you monitor", detail: "Each needs a mission, focus areas and keywords for suggestions to work.", cta: "Add communities", href: "/communities" },
        { n: "2", title: "Import your investigators", detail: "CSV import with column mapping; PubMed and RePORTER fill in the rest overnight.", cta: "Import", href: "/investigators" },
        { n: "3", title: "Save your first opportunities", detail: "Search the catalog, save a search, and Prospera starts suggesting recipients.", cta: "Open catalog", href: "/opportunities" },
      ];

  return (
    <>
      <EntryHeading
        eyebrow={viaInvite ? "Invitation accepted" : `Step ${total} of ${total} · Set up the workspace`}
        title={<>You&apos;re in {team.name}</>}
        lead={
          viaInvite
            ? `You joined as ${ROLE_LABEL[team.role] === "Owner" ? "an Owner" : ROLE_LABEL[team.role] === "Admin" ? "an Admin" : "a Member"}. Three things worth knowing before you start.`
            : "The workspace is empty until you add what the team monitors. Each step is optional and can be done later from Settings."
        }
      />
      <section className={listPanel}>
        {orientation.map((o) => (
          <Link key={o.n} href={o.href} className={cn(teamRow, "text-orbit-ink first:border-t-0 hover:bg-orbit-raised hover:text-orbit-ink")}>
            <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full border border-orbit-line font-orbit-mono text-[13px] font-medium text-orbit-blue">
              {o.n}
            </span>
            <div>
              <p className={rowTitle}>{o.title}</p>
              <p className={rowNote}>{o.detail}</p>
            </div>
            <span className={cn(teamRowEnd, "whitespace-nowrap text-[14.5px] font-[580] text-orbit-blue max-sm:pl-[52px]")}>{o.cta} →</span>
          </Link>
        ))}
      </section>
      <div className="flex justify-end">
        <Link href="/review" className={primaryRow}>
          Open Discover
        </Link>
      </div>
    </>
  );
}

/**
 * "How do you do research?" (PR 0.7): the seven-family grid, materials,
 * directions and the ORCID iD, saved to the viewer's own directory record.
 * Numbered as step 3 on the create-a-team path; a plain heading after an
 * invitation, where the other steps carry no numbers either.
 */
function ResearchStep({ investigator, numbered, total, onDone }: { investigator: SelfInvestigator; numbered: boolean; total: number; onDone: () => void }) {
  const toast = useOrbitToast();
  const [pending, startTransition] = useSubmitTransition();
  const [research, setResearch] = useState<SelfDeclaredFormValue>(investigator.research);
  const orcidId = useId();
  const [orcid, setOrcid] = useState(investigator.orcid);
  const [error, setError] = useState<string | null>(null);
  const orcidCheck = orcid.trim() ? parseOrcid(orcid) : null;
  const orcidError = orcidCheck && !orcidCheck.ok ? ORCID_PROBLEM[orcidCheck.reason] : undefined;

  const save = () =>
    startTransition(async () => {
      setError(null);
      const result = await saveSelfDeclaredAction({ investigatorId: investigator.id, research: selfDeclaredFormToInput(research), orcid });
      if (!result.ok) return setError(result.error);
      toast({ message: "Saved. You can change this any time from your profile." });
      onDone();
    });

  return (
    <>
      <EntryHeading
        eyebrow={numbered ? `Step 3 of ${total} · How do you do research?` : "Your research profile"}
        title="How do you do research?"
        lead={
          <>
            Two minutes that resolve most of what a public record leaves ambiguous: which kinds of work are yours, what materials you use, and where you&apos;re heading. Suggestions for {investigator.fullName} start from this.
          </>
        }
      />
      <section className={cn(panel, "flex flex-col gap-6 p-[clamp(18px,2.4vw,28px)]")}>
        <SelfDeclaredFields tone="night" value={research} onChange={setResearch} />
        <div className="flex flex-col gap-1.5">
          <label htmlFor={orcidId} className={label}>
            ORCID iD
          </label>
          <input
            id={orcidId}
            value={orcid}
            onChange={(e) => setOrcid(e.target.value)}
            placeholder="0000-0000-0000-0000"
            aria-invalid={orcidError ? true : undefined}
            aria-describedby={`${orcidId}-note`}
            className={cn(field, "max-w-[280px] font-orbit-mono", orcidError && "border-orbit-red")}
          />
          <p id={`${orcidId}-note`} className={cn(note, orcidError && "text-orbit-red")}>
            {orcidError ?? "0000-0000-0000-0000 or the orcid.org link. It anchors your publications across affiliations — pre-UCSF papers included."}
          </p>
        </div>
        {error ? (
          <p className="text-[14px] leading-normal text-orbit-red" role="alert">
            {error}
          </p>
        ) : null}
      </section>
      <div className={foot}>
        <button type="button" onClick={onDone} className={quiet}>
          Skip for now
        </button>
        <button type="button" onClick={save} disabled={pending || Boolean(orcidError)} className={primaryRow}>
          {pending ? "Saving…" : "Save and continue"}
        </button>
      </div>
    </>
  );
}

/** `?step=research` for someone with no directory record. */
function NotInDirectoryStep() {
  return (
    <>
      <EntryHeading
        title="How do you do research?"
        lead="This step is for people who are also in the investigator directory, and no directory record carries your email. A strategist can add you from Investigators → Import; the same questions are then on your profile page."
      />
      <div className="flex justify-end">
        <Link href="/review" className={primaryRow}>
          Open Discover
        </Link>
      </div>
    </>
  );
}
