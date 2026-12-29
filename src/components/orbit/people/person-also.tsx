"use client";

/**
 * "Also in range for what you might raise" (profile spec, section 11): the
 * short list under a person's Connections map. The map above it is not
 * touched.
 *
 * It is asked for when the section is first opened, the way the map is, and
 * it is a read: each of the person's listed notices is read the way its own
 * page reads it, so the people named here are the people that page lists in
 * range. The rule that turns the answer into the list is `buildAlso`.
 */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { loadAlsoInRangeAction } from "@/app/actions/orbit-raise-actions";
import { h2 } from "@/components/orbit/people/profile-parts";
import { TierMark } from "@/components/orbit/tier-mark";
import { ALSO_HEADING, ALSO_READING, ALSO_UNREAD, alsoNotices, buildAlso, type AlsoFacts } from "@/lib/orbit/people/also";
import type { RaiseView } from "@/lib/orbit/people/raise";

const link = "font-semibold text-orbit-blue hover:underline hover:underline-offset-4 max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center";

export function PersonAlso({ personId, firstName, community, raise }: { personId: string; firstName: string; community: string | null; raise: Pick<RaiseView, "groups" | "shown"> }) {
  const asked = useMemo(() => alsoNotices(raise).ids, [raise]);
  const key = asked.join(",");
  // Undefined while it is being read, null where it could not be.
  const [read, setRead] = useState<{ key: string; facts: AlsoFacts | null } | null>(null);
  const facts = !asked.length ? EMPTY : read && read.key === key ? read.facts : undefined;

  useEffect(() => {
    if (!asked.length) return;
    let live = true;
    const keep = (found: AlsoFacts | null) => {
      if (live) setRead({ key, facts: found });
    };
    loadAlsoInRangeAction({ investigatorId: personId, notices: asked }).then(
      (answer) => keep(answer.ok ? answer.facts : null),
      () => keep(null),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the notices asked about, not on the list object
  }, [personId, key]);

  const view = useMemo(() => (facts ? buildAlso({ facts, raise, personId, firstName, slug: community }) : null), [facts, raise, personId, firstName, community]);

  return (
    <section data-also={facts === undefined ? "reading" : facts === null ? "unread" : "ready"} aria-labelledby="also-in-range" className="mt-10 flex flex-col gap-4 border-t border-orbit-rule pt-8">
      <h2 id="also-in-range" className={h2}>
        {ALSO_HEADING}
      </h2>
      {view ? (
        <>
          {view.people.length ? <p className="max-w-[76ch] text-[15px] leading-[1.55] text-orbit-text">{view.line}</p> : null}
          {view.people.length ? (
            <ul className="flex flex-col">
              {view.people.map((p) => (
                <li key={p.id} data-also-person={p.id} className="grid gap-x-8 gap-y-2 border-t border-orbit-rule py-4 first:border-t-0 min-[900px]:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
                  <div className="flex flex-col gap-0.5">
                    <Link href={p.href} className={`${link} text-[15px]`}>
                      {p.name}
                    </Link>
                    {p.papers ? <span className="text-[14px] text-orbit-muted">{p.papers}</span> : null}
                  </div>
                  <div className="flex flex-col gap-2">
                    <ul className="flex flex-col gap-2">
                      {p.notices.map((n) => (
                        <li key={n.opportunityId} data-also-notice={n.opportunityId} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[14px] leading-[1.5] text-orbit-text">
                          <TierMark tier={n.tier} explain={false} />
                          <span className="text-orbit-muted">for</span>
                          <Link href={n.href} className={link}>
                            {n.title}
                          </Link>
                        </li>
                      ))}
                    </ul>
                    {p.more ? <p className="text-[14px] text-orbit-muted">{p.more}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p data-also-none className="max-w-[76ch] text-[15px] leading-[1.55] text-orbit-muted">
              {view.none}
            </p>
          )}
          {view.morePeople || view.cut ? <p className="max-w-[76ch] text-[14px] leading-[1.5] text-orbit-muted">{[view.morePeople, view.cut].filter(Boolean).join(" ")}</p> : null}
        </>
      ) : (
        <p role={facts === undefined ? "status" : undefined} className="max-w-[76ch] text-[15px] leading-[1.55] text-orbit-muted">
          {facts === undefined ? ALSO_READING : ALSO_UNREAD}
        </p>
      )}
    </section>
  );
}

const EMPTY: AlsoFacts = { notices: [], together: null };
