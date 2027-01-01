"use client";

import { useCallback, useState } from "react";
import { loadOwnPairEvidenceAction } from "@/app/actions/orbit-own-connections-actions";
import { LazyPersonMap } from "@/components/orbit/connections/lazy";
import type { PairReader } from "@/components/orbit/connections/use-connections";
import { OwnCoAuthors, type CoAuthorPaper } from "@/components/orbit/investigator/me-coauthors";
import { body, small as note } from "@/components/orbit/people/profile-parts";
import type { FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import type { CoAuthorsView } from "@/lib/orbit/coauthors/model";
import type { PersonConnections } from "@/lib/orbit/connections/load";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

const MAP_READING = "Reading your connections…";
const MAP_UNREAD = "Your connections could not be read just now, so the map is not drawn. Please try again in a little while.";
const MAP_UNPLACED = "You are not on the map yet, so there are no connections to show.";

/** In the order they are offered. The first is the one the page opens on (owner's request, 2026-12-30). */
const VIEWS = [
  ["map", "Within Prospera"],
  ["all", "All co-authors"],
] as const;

/**
 * Connections on a person's own page, two ways. "Within Prospera", which
 * comes first and is open on arrival, is the map the office's profile of
 * them draws, which joins only the investigators Prospera holds. "All
 * co-authors" counts everyone on their papers, wherever they work, and
 * draws the ones they write with most as the same kind of map. Nobody
 * else's page can be opened from either. Opening a pair on the map asks the
 * server for the papers the two share, which is the one thing this asks for
 * after the page has loaded, and a read.
 */
export function OwnConnections({ token, fingerprint, map, coAuthors, papers }: { token: string; fingerprint: FingerprintPerson; map: PersonConnections | null | undefined; coAuthors: CoAuthorsView | undefined; papers: readonly CoAuthorPaper[] }) {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>(VIEWS[0][0]);
  const read = useCallback<PairReader>((first, second) => loadOwnPairEvidenceAction({ token, first, second }), [token]);
  if (map === undefined || coAuthors === undefined)
    return (
      <p role="status" data-map="reading" className={body}>
        {MAP_READING}
      </p>
    );
  return (
    <div className="flex flex-col gap-6">
      <div role="group" aria-label="Which connections to show" className="flex flex-wrap gap-x-6 border-b border-orbit-line">
        {VIEWS.map(([id, word]) => (
          <button key={id} type="button" data-connections-view={id} aria-pressed={view === id} onClick={() => setView(id)} className={cn("-mb-px inline-flex min-h-[44px] items-center border-b-2 text-[15px]", view === id ? "border-orbit-blue font-semibold text-white" : "border-transparent text-orbit-muted hover:text-orbit-ink")}>
            {word}
          </button>
        ))}
      </div>
      {view === "all" ? (
        <OwnCoAuthors view={coAuthors} papers={papers} fingerprint={fingerprint} />
      ) : map === null || map.ego === null ? (
        <p data-map={map === null ? "unread" : "unplaced"} className={cn(body, "max-w-[76ch]")}>
          {map === null ? MAP_UNREAD : MAP_UNPLACED}
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          <p className={cn(note, "flex max-w-[80ch] items-center gap-2")}>
            Select someone to see what joins you.
            <HelpMark about="Who is on this map">Only investigators in the communities Prospera holds: the ones you have published with, and the ones whose work is close to yours.</HelpMark>
          </p>
          <LazyPersonMap pack={map.pack} scope={map.scope} ego={map.ego} fingerprint={fingerprint} read={read} />
        </div>
      )}
    </div>
  );
}
