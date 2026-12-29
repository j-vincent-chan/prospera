import Link from "next/link";
import { OWN_PAGES_HREF } from "@/lib/orbit/links/paths";
import { ORBIT_ROOT } from "@/lib/orbit/paths";
import { cn } from "@/lib/utils/cn";

export type OrbitView = "strategist" | "investigator";

const VIEWS: ReadonlyArray<{ view: OrbitView; href: string; label: string }> = [
  { view: "strategist", href: ORBIT_ROOT, label: "Strategist" },
  { view: "investigator", href: OWN_PAGES_HREF, label: "Investigator" },
];

/**
 * Strategist | Investigator, for an account that is both. Two links, not a
 * setting: the address says which view is open, and nothing is remembered.
 */
export function OrbitViewSwitch({ view, investigatorHref = OWN_PAGES_HREF, className }: { view: OrbitView; /** Where "Investigator" leads: the account's own pages, or the list of everyone for an account that has none. */ investigatorHref?: string; className?: string }) {
  return (
    <nav aria-label="View" className={cn("inline-flex shrink-0 rounded-[8px] border border-orbit-line p-[3px]", className)}>
      {VIEWS.map((v) => (
        <Link
          key={v.view}
          href={v.view === "investigator" ? investigatorHref : v.href}
          prefetch={false}
          aria-current={v.view === view ? "page" : undefined}
          className={cn("inline-flex min-h-[38px] items-center rounded-[6px] px-2.5 text-[14px] font-[560] hover:text-orbit-ink", v.view === view ? "bg-orbit-raised text-orbit-ink" : "text-orbit-muted")}
        >
          {v.label}
        </Link>
      ))}
    </nav>
  );
}
