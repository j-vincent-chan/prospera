"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { WhoSeesPanel } from "@/components/orbit/investigator/who-sees";
import { OrbitMoreMenu } from "@/components/orbit/orbit-more-menu";
import { TabBarLinks, TopNavLinks, type NavLink } from "@/components/orbit/orbit-nav";
import { OWN_OPPORTUNITIES_HREF, OWN_PAGES_HREF, RECORD_PAGE, type InvestigatorNavKey } from "@/lib/orbit/links/paths";
import { ORBIT_ROOT } from "@/lib/orbit/paths";

/**
 * The redesigned Investigator view's navigation (investigator plan, step 1):
 * the strategists' header and phone bar, with the investigator's own pages.
 * Search is the header's button, where a strategist's is. It is a link to
 * the field on Opportunities: the words are typed there and never go into an
 * address.
 */
const LABEL: Record<Exclude<InvestigatorNavKey, "search"> | "opportunities", string> = { "for-you": "Today", opportunities: "Opportunities", pursuits: "Pursuits", research: "My research", record: "My record" };

/** One opportunity sits under Opportunities, wherever it was opened from. */
function useLinks(record: boolean): NavLink[] {
  const path = (usePathname() ?? "").replace(/\/$/, "");
  const keys = ["for-you", "opportunities", "pursuits", "research", ...(record ? [RECORD_PAGE] : [])] as Array<keyof typeof LABEL>;
  return keys.map((id) => {
    const href = id === "for-you" ? OWN_PAGES_HREF : `${OWN_PAGES_HREF}/${id}`;
    return { id, label: LABEL[id], href, current: path === href || (id === "opportunities" && path.startsWith(`${OWN_OPPORTUNITIES_HREF}/`)) };
  });
}

type Props = { /** "My record" is a page only where its setting is on. */ record: boolean };

export const MeTopNav = ({ record }: Props) => <TopNavLinks links={useLinks(record)} />;
export const MeTabBar = ({ record }: Props) => <TabBarLinks links={useLinks(record)} />;

/** The search field's id on Opportunities. */
export const SEARCH_FIELD = "me-search";

export function MeSearchLink() {
  return (
    <Link
      href={`${OWN_OPPORTUNITIES_HREF}#${SEARCH_FIELD}`}
      prefetch={false}
      // Already on the page: the address changes nothing, so the field is focused here.
      onClick={() => document.getElementById(SEARCH_FIELD)?.focus()}
      className="inline-flex min-h-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded-[7px] border border-orbit-line px-[9px] py-1.5 text-[14px] font-semibold text-orbit-ink hover:bg-orbit-raised hover:text-orbit-ink min-[901px]:px-[17px] min-[901px]:py-2 min-[901px]:text-[15px]"
    >
      Search<span className="hidden min-[1100px]:inline">&nbsp;everything</span>
    </Link>
  );
}

/** "More": the way back on a screen too narrow for the header's switch, who sees what, and signing out. */
export function MeMore({ record }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <OrbitMoreMenu links={[{ href: ORBIT_ROOT, label: "Strategist view" }]} actions={[{ label: "Who sees what", onClick: () => setOpen(true) }]} classic={null} />
      <WhoSeesPanel open={open} onClose={() => setOpen(false)} record={record} />
    </>
  );
}
