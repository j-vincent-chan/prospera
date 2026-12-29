"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { WhoSeesPanel } from "@/components/orbit/investigator/who-sees";
import { OrbitMoreMenu } from "@/components/orbit/orbit-more-menu";
import { TabBarLinks, TopNavLinks, type NavLink } from "@/components/orbit/orbit-nav";
import { OPPORTUNITY_PAGES, OWN_PAGES_HREF, RECORD_PAGE, type InvestigatorNavKey } from "@/lib/orbit/links/paths";
import { ORBIT_ROOT } from "@/lib/orbit/paths";
import { cn } from "@/lib/utils/cn";

/**
 * The redesigned Investigator view's navigation (investigator plan, step 1):
 * the strategists' header and phone bar, with the investigator's own pages.
 * Search is the header's button, where a strategist's is. It is a link: the
 * words are typed on the page it opens and never go into an address.
 */
const SEARCH_HREF = `${OWN_PAGES_HREF}/search`;
const LABEL: Record<Exclude<InvestigatorNavKey, "search">, string> = { "for-you": "Today", pursuits: "Pursuits", research: "My research", record: "My record" };

/** An opportunity opens from Today, so Today is marked while one is open. */
function useLinks(record: boolean): NavLink[] {
  const path = (usePathname() ?? "").replace(/\/$/, "");
  const keys = ["for-you", "pursuits", "research", ...(record ? [RECORD_PAGE] : [])] as Array<keyof typeof LABEL>;
  return keys.map((id) => {
    const href = id === "for-you" ? OWN_PAGES_HREF : `${OWN_PAGES_HREF}/${id}`;
    return { id, label: LABEL[id], href, current: path === href || (id === "for-you" && path.startsWith(`${OWN_PAGES_HREF}/${OPPORTUNITY_PAGES}/`)) };
  });
}

type Props = { /** "My record" is a page only where its setting is on. */ record: boolean };

export const MeTopNav = ({ record }: Props) => <TopNavLinks links={useLinks(record)} />;
export const MeTabBar = ({ record }: Props) => <TabBarLinks links={useLinks(record)} />;

export function MeSearchLink() {
  const current = usePathname() === SEARCH_HREF;
  return (
    <Link
      href={SEARCH_HREF}
      prefetch={false}
      aria-current={current ? "page" : undefined}
      className={cn("inline-flex min-h-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded-[7px] border px-[9px] py-1.5 text-[14px] font-semibold text-orbit-ink hover:bg-orbit-raised hover:text-orbit-ink min-[901px]:px-[17px] min-[901px]:py-2 min-[901px]:text-[15px]", current ? "border-orbit-blue" : "border-orbit-line")}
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
