import { classicOnce } from "@/lib/orbit/cut-over";
import Link from "next/link";
import { ORBIT_LABELS, type OrbitSectionId } from "@/lib/orbit/paths";

/**
 * What a section shows before it is built. It says so, says what the section
 * will hold, and sends the person to the classic screen where that work is
 * today. Nothing here is a mock-up of the finished page: an empty section
 * shows no counts, no people and no notices.
 */
const SECTIONS: Record<OrbitSectionId, { will: string; classic: { label: string; href: string } }> = {
  today: { will: "It will list what needs you first: replies to answer, deadlines coming up, and new matches to look at.", classic: { label: "Discover", href: "/review" } },
  opportunities: { will: "It will hold the funding opportunities, with a search in plain words and a page for each one.", classic: { label: "Funding Notices", href: "/opportunities" } },
  people: { will: "It will hold the investigators, each with their research themes and the opportunities that match them.", classic: { label: "Investigators", href: "/investigators" } },
  pipeline: { will: "It will follow each pursuit from the first message to the outcome.", classic: { label: "Outreach", href: "/outreach" } },
  landscape: { will: "It will show a community as a whole: its themes, its people, and the opportunities nobody matches.", classic: { label: "Communities", href: "/communities" } },
};

export function OrbitEmptySection({ section, community, classicAvailable }: { section: OrbitSectionId; /** The chosen community's name; null for all communities. */ community: string | null; classicAvailable: boolean }) {
  const s = SECTIONS[section];
  return (
    <section aria-labelledby="orbit-section-title" className="flex flex-col gap-4 pb-2.5 pt-[clamp(22px,2.8vw,42px)]">
      <p className="font-orbit-mono text-orbit-label font-medium uppercase text-orbit-blue">
        {ORBIT_LABELS[section]} · {community ?? "All communities"}
      </p>
      <h1 id="orbit-section-title" className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">
        {ORBIT_LABELS[section]} is not built yet.
      </h1>
      <p className="max-w-[860px] font-orbit-serif text-orbit-lead text-orbit-text">
        {s.will} Until then, that work is on {s.classic.label} in classic Prospera.
      </p>
      {classicAvailable ? (
        <p className="pt-2">
          <Link href={classicOnce(s.classic.href)} prefetch={false} className="inline-flex min-h-[44px] items-center justify-center rounded-[7px] bg-orbit-act px-[17px] py-2 text-[15px] font-semibold text-orbit-act-ink hover:text-orbit-act-ink hover:brightness-110">
            Open {s.classic.label} in classic Prospera
          </Link>
        </p>
      ) : null}
    </section>
  );
}
