import { InvestigatorsScreen, type DirectoryRowView } from "@/components/investigators/investigators-screen";
import { getDirectory } from "@/lib/investigators/cached-directory";
import { directoryCounts, filterDirectory, loadDirectory } from "@/lib/investigators/directory";
import { INVESTIGATORS_PER_PAGE, parseInvestigatorsState } from "@/lib/investigators/list-state";
import { headerSummary, personInitials } from "@/lib/investigators/sources";
import { createClient } from "@/lib/supabase/server";
import { leadToOrbit } from "@/lib/orbit/cut-over-server";

export const dynamic = "force-dynamic";

export default async function InvestigatorsPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  // Orbit, plan PR 11: for a team whose default is Orbit, this address leads to Orbit's page. For every other team this returns at once.
  await leadToOrbit("/investigators", searchParams);
  const state = parseInvestigatorsState(searchParams);
  const supabase = createClient();
  // The directory from the data cache (five minutes, revalidated by every write that touches it); the live read only when no service-role client is configured.
  const { people, communities } = await getDirectory(() => loadDirectory(supabase));
  const filtered = filterDirectory(people, state);
  const summary = headerSummary(directoryCounts(people));

  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / INVESTIGATORS_PER_PAGE));
  const index = Math.min(state.page, pages);
  const slice = filtered.slice((index - 1) * INVESTIGATORS_PER_PAGE, index * INVESTIGATORS_PER_PAGE);

  const rows: DirectoryRowView[] = slice.map((p) => ({
    id: p.id,
    fullName: p.fullName,
    initials: personInitials(p.fullName),
    email: p.email,
    departmentLine: p.departmentLine,
    communityLabel: p.communityLabel,
    tagsLine: p.tags.slice(0, 4).join(" · "),
    chips: p.chips,
    nihProfileId: p.nihProfileId,
    orcid: p.orcid,
    profilesUrlName: p.profilesUrlName,
  }));

  return (
    <InvestigatorsScreen
      summary={summary}
      rows={rows}
      totalInDirectory={people.length}
      state={{ ...state, page: index }}
      communities={communities}
      page={{ index, perPage: INVESTIGATORS_PER_PAGE, total }}
    />
  );
}
