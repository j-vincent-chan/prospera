"use client";

import { useState } from "react";
import { setMemberCommunitiesAction } from "@/app/actions/orbit-served-actions";
import { button, overline } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import type { ServedPage } from "@/lib/orbit/served-load";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * Which communities each member of the team serves. One row for each
 * person, a tick for each community, and Save on the row that changed.
 *
 * No ticks means every community, which is how everyone starts. A person
 * with ticks sees only those communities in Orbit: the others leave their
 * picker, and "all" for them means their own together.
 */
export function ServedScreen({ page }: { page: ServedPage }) {
  const [saved, setSaved] = useState<Record<string, string[]>>(() => Object.fromEntries(page.members.map((m) => [m.id, m.served])));
  const [draft, setDraft] = useState<Record<string, string[]>>(saved);
  const { pending, write } = useOrbitWrite();

  const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id) => b.includes(id));
  const toggle = (memberId: string, communityId: string) =>
    setDraft((d) => {
      const now = d[memberId] ?? [];
      return { ...d, [memberId]: now.includes(communityId) ? now.filter((id) => id !== communityId) : [...now, communityId] };
    });
  const summary = (ids: readonly string[]) => (ids.length === 0 ? "Sees every community" : ids.length === 1 ? "Sees one community" : `Sees ${ids.length} communities together`);

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-2.5 pb-6 pt-[clamp(18px,2.4vw,34px)]">
        <p className={cn(overline, "text-orbit-blue")}>Team · {page.team}</p>
        <h1 className="max-w-[1100px] text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">Communities each person serves</h1>
        <p className="max-w-[820px] text-orbit-lead text-orbit-text">Tick the communities a person works with. They then see only those in Orbit, and the others are hidden from them.</p>
        <p className="flex max-w-[820px] items-center gap-2 text-[14px] text-orbit-muted">
          No ticks means every community, including any added later.
          <HelpMark about="What this does and does not do">
            This is what a person is shown, not a permission: the records stay the team’s, and the classic screens are unchanged. Only the team’s owner and admins can change this.
          </HelpMark>
        </p>
        {page.ready ? null : (
          <p role="note" className="max-w-[820px] text-[14px] text-orbit-amber">
            This needs a database change that has not been applied yet (team_member_communities). Until it is, everyone sees every community and nothing here can be saved.
          </p>
        )}
      </header>

      {page.communities.length === 0 ? (
        <p className="border-y border-orbit-rule py-8 text-orbit-text">No community is being monitored, so there is nothing to choose between.</p>
      ) : (
        <ul className="flex flex-col border-b border-orbit-rule">
          {page.members.map((m) => {
            const mine = draft[m.id] ?? [];
            const changed = !same(mine, saved[m.id] ?? []);
            return (
              <li key={m.id} data-member={m.id} className="grid items-start gap-x-8 gap-y-3 border-t border-orbit-rule py-5 min-[901px]:grid-cols-[minmax(180px,260px)_minmax(0,1fr)_auto]">
                <div className="flex flex-col gap-0.5">
                  <p className="text-[16px] font-semibold text-orbit-ink">
                    {m.name}
                    {m.isYou ? <span className="font-normal text-orbit-muted"> · you</span> : null}
                  </p>
                  <p className="text-[13px] text-orbit-muted">{m.role}</p>
                </div>
                <fieldset className="flex min-w-0 flex-col gap-2">
                  <legend className="sr-only">Communities {m.name} serves</legend>
                  <div className="flex flex-wrap gap-x-6 gap-y-1">
                    {page.communities.map((c) => (
                      <label key={c.id} className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[15px] text-orbit-text">
                        <input type="checkbox" className="size-[18px] accent-[rgb(var(--orbit-act))]" checked={mine.includes(c.id)} disabled={pending || !page.ready} onChange={() => toggle(m.id, c.id)} />
                        {c.label}
                      </label>
                    ))}
                  </div>
                  <p className="text-[13px] text-orbit-muted" data-summary>
                    {summary(mine)}
                    {changed ? " · not saved yet" : ""}
                  </p>
                </fieldset>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={button}
                    disabled={!changed || pending || !page.ready}
                    onClick={() =>
                      write(
                        () => setMemberCommunitiesAction({ userId: m.id, communityIds: mine }),
                        (r) => {
                          setSaved((s) => ({ ...s, [m.id]: r.served }));
                          setDraft((d) => ({ ...d, [m.id]: r.served }));
                          return { message: r.served.length ? `Saved. ${m.name} now sees ${r.served.length === 1 ? "one community" : `${r.served.length} communities`}.` : `Saved. ${m.name} now sees every community.` };
                        },
                      )
                    }
                  >
                    Save
                  </button>
                  {mine.length ? (
                    <button type="button" className={cn(button, "border-transparent")} disabled={pending || !page.ready} onClick={() => setDraft((d) => ({ ...d, [m.id]: [] }))}>
                      Show every community
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
