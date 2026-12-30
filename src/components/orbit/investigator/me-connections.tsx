"use client";

import { useCallback } from "react";
import { loadOwnPairEvidenceAction } from "@/app/actions/orbit-own-connections-actions";
import { LazyPersonMap } from "@/components/orbit/connections/lazy";
import type { PairReader } from "@/components/orbit/connections/use-connections";
import { body, small as note } from "@/components/orbit/people/profile-parts";
import type { FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import type { PersonConnections } from "@/lib/orbit/connections/load";
import { cn } from "@/lib/utils/cn";

const MAP_READING = "Reading your connections…";
const MAP_UNREAD = "Your connections could not be read just now, so the map is not drawn. Please try again in a little while.";
const MAP_UNPLACED = "You are not on the map yet, so there are no connections to show.";

/**
 * Their own Connections map, as the office's profile of them draws it.
 * Nobody else's page in Prospera can be opened from it. Opening a pair asks
 * the server for the papers the two share, which is the one thing this asks
 * for after the page has loaded, and a read.
 */
export function OwnConnections({ token, fingerprint, map }: { token: string; fingerprint: FingerprintPerson; map: PersonConnections | null | undefined }) {
  const read = useCallback<PairReader>((first, second) => loadOwnPairEvidenceAction({ token, first, second }), [token]);
  if (map === undefined)
    return (
      <p role="status" data-map="reading" className={body}>
        {MAP_READING}
      </p>
    );
  if (map === null || map.ego === null)
    return (
      <p data-map={map === null ? "unread" : "unplaced"} className={cn(body, "max-w-[76ch]")}>
        {map === null ? MAP_UNREAD : MAP_UNPLACED}
      </p>
    );
  return (
    <div className="flex flex-col gap-5">
      <p className={cn(note, "max-w-[80ch]")}>The people you have published with, and people whose work is close to yours, drawn from the same papers as the rest of this page. Select someone to see what joins you.</p>
      <LazyPersonMap pack={map.pack} scope={map.scope} ego={map.ego} fingerprint={fingerprint} read={read} />
    </div>
  );
}
