"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { COMMUNITY_PARAM, chosenCommunity, ORBIT_SECTIONS, orbitSectionOf, withCommunity } from "@/lib/orbit/paths";
import { cn } from "@/lib/utils/cn";

export type NavCommunity = { slug: string; label: string };

/** The five sections with the chosen community carried on each link, and which one the address is in. */
function useSections() {
  const current = orbitSectionOf(usePathname() ?? "");
  const community = useSearchParams()?.get(COMMUNITY_PARAM) ?? null;
  return ORBIT_SECTIONS.map((s) => ({ ...s, href: withCommunity(s.href, community), current: s.id === current }));
}

/** The header's navigation, above 900px. The current section is brighter and sits on a blue line drawn over the header's rule. */
export function OrbitTopNav() {
  const sections = useSections();
  return (
    <nav aria-label="Primary" className="hidden gap-[clamp(14px,2vw,30px)] self-stretch min-[901px]:flex">
      {sections.map((s) => (
        <Link
          key={s.id}
          href={s.href}
          aria-current={s.current ? "page" : undefined}
          className={cn(
            "relative inline-flex min-h-[44px] items-center whitespace-nowrap text-[15px] font-[520] hover:text-orbit-ink",
            s.current ? "text-orbit-ink after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-orbit-blue" : "text-orbit-muted",
          )}
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );
}

/** The same five links as a bar fixed to the bottom of a phone, at 900px and below. Words, not icons; each target is 56px tall. */
export function OrbitTabBar() {
  const sections = useSections();
  return (
    <nav aria-label="Primary, phone" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-orbit-line bg-orbit-ground pb-[env(safe-area-inset-bottom)] min-[901px]:hidden">
      {sections.map((s) => (
        <Link
          key={s.id}
          href={s.href}
          aria-current={s.current ? "page" : undefined}
          className={cn(
            "inline-flex min-h-[56px] flex-auto items-center justify-center px-1 text-[12.5px] font-[520] tracking-[-0.01em]",
            s.current ? "text-orbit-blue shadow-[inset_0_2px_rgb(var(--orbit-blue))] hover:text-orbit-blue" : "text-orbit-muted hover:text-orbit-ink",
          )}
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * The community picker. The choice lives in the address (`?community=<slug>`),
 * so it survives a reload, can be shared, and reaches the server with the
 * request. A slug that is not on the list reads as all communities.
 */
export function OrbitCommunityPicker({ communities }: { communities: NavCommunity[] }) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const params = useSearchParams();
  const chosen = chosenCommunity(communities, params?.get(COMMUNITY_PARAM));

  const choose = (slug: string) => {
    const next = new URLSearchParams(params?.toString() ?? "");
    if (slug) next.set(COMMUNITY_PARAM, slug);
    else next.delete(COMMUNITY_PARAM);
    const query = next.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  return (
    <select
      aria-label="Community"
      value={chosen?.slug ?? ""}
      onChange={(e) => choose(e.target.value)}
      // 16px on a phone: a smaller control makes iOS zoom the page when it takes focus. It gives up width before the logo or the search button does.
      className="min-h-[44px] w-auto max-w-[190px] shrink cursor-pointer rounded-[7px] border border-orbit-line bg-orbit-ground px-1.5 py-1.5 text-[16px] font-medium text-orbit-ink hover:bg-orbit-raised min-[901px]:max-w-[220px] min-[901px]:shrink-0 min-[901px]:px-3 min-[901px]:py-2 min-[901px]:text-[15px]"
    >
      <option value="">All communities</option>
      {communities.map((c) => (
        <option key={c.slug} value={c.slug}>
          {c.label}
        </option>
      ))}
    </select>
  );
}
