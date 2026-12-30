"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useLooking, useMeKey } from "@/components/orbit/investigator/me-key";
import { NotMePanel, type MePerson } from "@/components/orbit/investigator/not-me";
import { WhoSeesPanel } from "@/components/orbit/investigator/who-sees";
import { OrbitMoreMenu } from "@/components/orbit/orbit-more-menu";
import { TabBarLinks, TopNavLinks, type NavLink } from "@/components/orbit/orbit-nav";
import { isViewAs, linkPath, opportunitiesPath, OPPORTUNITY_PAGES, OWN_ACCOUNT, RECORD_PAGE, VIEW_AS_HREF, type InvestigatorNavKey } from "@/lib/orbit/links/paths";
import { ME_TABS } from "@/lib/orbit/investigator/me-tabs";
import { ORBIT_ROOT } from "@/lib/orbit/paths";

/**
 * The Investigator view's navigation (investigator plan, step 1):
 * the strategists' header and phone bar, with the investigator's own pages.
 * Search is the header's button, where a strategist's is. It is a link to
 * the field on Opportunities: the words are typed there and never go into an
 * address.
 */
const LABEL: Record<InvestigatorNavKey | "opportunities", string> = { overview: "Overview", research: "Research", grants: "Grants", trials: "Clinical Trials", collaborators: "Collaborators", "for-you": "New Opportunities", opportunities: "Opportunities", record: "My record" };

/** The phone bar's words, where the full name would not fit beside five others. */
const SHORT: Partial<Record<keyof typeof LABEL, string>> = { trials: "Trials", collaborators: "People", "for-you": "New" };

/** One opportunity sits under Opportunities, wherever it was opened from. */
function useLinks(record: boolean): NavLink[] {
  const token = useMeKey();
  const path = (usePathname() ?? "").replace(/\/$/, "");
  const keys = [...ME_TABS.map(([id]) => id), "for-you"] as Array<keyof typeof LABEL>;
  // The list, Pursuits and My record are reached from New Opportunities, and sit under it.
  const under = [OPPORTUNITY_PAGES, ...(record ? [RECORD_PAGE] : [])].map((p) => `${linkPath(token)}/${p}`);
  return keys.map((id) => {
    const href = id === "for-you" ? linkPath(token) : `${linkPath(token)}/${id}`;
    return { id, label: LABEL[id], short: SHORT[id], href, current: path === href || (id === "for-you" && under.some((u) => path === u || path.startsWith(`${u}/`))) };
  });
}

type Props = { /** "My record" is a page only where its setting is on. */ record: boolean };

export const MeTopNav = ({ record }: Props) => <TopNavLinks links={useLinks(record)} />;
export const MeTabBar = ({ record }: Props) => <TabBarLinks links={useLinks(record)} />;

/** The search field's id on Opportunities. */
export const SEARCH_FIELD = "me-search";

export function MeSearchLink() {
  const token = useMeKey();
  if (isViewAs(token)) return null;
  return (
    <Link
      href={`${opportunitiesPath(token)}#${SEARCH_FIELD}`}
      prefetch={false}
      // Already on the page: the address changes nothing, so the field is focused here.
      onClick={() => document.getElementById(SEARCH_FIELD)?.focus()}
      className="inline-flex min-h-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded-[7px] border border-orbit-line px-[9px] py-1.5 text-[14px] font-semibold text-orbit-ink hover:bg-orbit-raised hover:text-orbit-ink min-[901px]:px-[17px] min-[901px]:py-2 min-[901px]:text-[15px]"
    >
      Search<span className="hidden min-[1100px]:inline">&nbsp;everything</span>
    </Link>
  );
}

/**
 * "More". Signed in: the way back on a screen too narrow for the header's
 * switch, who sees what, and signing out. On a personal link there is no way
 * into the strategists' app and nothing to sign out of: who sees what, and
 * "This isn't me".
 */
export function MeMore({ record, person }: Props & { person: MePerson | null }) {
  const looking = useLooking();
  const own = useMeKey() === OWN_ACCOUNT || looking;
  const [open, setOpen] = useState<"who" | "not-me" | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      <OrbitMoreMenu links={own ? [{ href: ORBIT_ROOT, label: "Strategist view" }, ...(looking ? [{ href: VIEW_AS_HREF, label: "View as someone else" }] : [])] : []} actions={[{ label: "Who sees what", onClick: () => setOpen("who") }, ...(person ? [{ label: "This isn’t me", onClick: () => setOpen("not-me") }] : [])]} classic={null} account={own} />
      <WhoSeesPanel open={open === "who"} onClose={close} record={record} />
      {person ? <NotMePanel open={open === "not-me"} onClose={close} person={person} /> : null}
    </>
  );
}
