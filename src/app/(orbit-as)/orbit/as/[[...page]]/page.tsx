import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { z } from "zod";
import { mePage } from "@/components/orbit/investigator/me-pages";
import { MeShell } from "@/components/orbit/investigator/me-shell";
import { ViewAsFrame } from "@/components/orbit/investigator/view-as-frame";
import { ViewAsList } from "@/components/orbit/investigator/view-as-list";
import { getOrbitContext } from "@/lib/orbit/context";
import { recordOn } from "@/lib/orbit/record/on";
import { fixtureViewable, listViewable, openViewAs, viewableName } from "@/lib/orbit/investigator/view-as";
import { hasInvestigatorView } from "@/lib/orbit/links/account";
import { VIEW_AS_HREF, viewAsToken } from "@/lib/orbit/links/paths";
import { orbitFontVariables } from "../../../../(orbit)/orbit/fonts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Says whose page this is and what is different from what they see. On every page, because the words under it speak to them. */
function Looking({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <div role="note" className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 rounded-[8px] border border-orbit-line bg-orbit-raised px-4 py-2.5 text-[14px] leading-normal text-orbit-text">
        <p className="m-0 min-w-0 flex-[1_1_420px]">
          <b className="font-semibold text-orbit-ink">Viewing as {name}.</b> “You” on this page means them. You can look and not answer. What they keep private is left out, such as weeks away and what they saved, so their own pages can show other dates and another order.
        </p>
        <Link href={VIEW_AS_HREF} prefetch={false} className="inline-flex min-h-[44px] items-center font-[580] text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4">
          Choose someone else
        </Link>
      </div>
      {children}
    </>
  );
}

/**
 * /orbit/as: everyone in the directory, and /orbit/as/<id>: that person's
 * pages as they see them, for the accounts allowed to look
 * (`investigator/view-as.ts`). Anyone else gets a 404, as if it were not
 * there. Read only, and without what the person keeps private.
 */
export default async function ViewAsPages({ params, searchParams }: { params: { page?: string[] }; searchParams?: Record<string, string | string[] | undefined> }) {
  const context = await getOrbitContext();
  const admin = await openViewAs(context);
  if (!admin && !context.fixtures) notFound();

  const [id, ...rest] = params.page ?? [];
  if (!id) {
    const [people, own] = await Promise.all([admin ? listViewable(admin) : fixtureViewable(), hasInvestigatorView(context)]);
    return (
      <ViewAsFrame fontVariables={orbitFontVariables}>
        <ViewAsList people={people} own={own} />
      </ViewAsFrame>
    );
  }
  const name = z.string().uuid().safeParse(id).success ? (admin ? await viewableName(admin, id) : (fixtureViewable().find((p) => p.id === id)?.name ?? null)) : null;
  if (!name) notFound();
  const token = viewAsToken(id);
  const page = await mePage({ token, opened: admin ? { admin, link: { investigatorId: id, teamId: context.team.id } } : null, context }, rest, searchParams);
  return (
    <MeShell fontVariables={orbitFontVariables} fixtures={context.fixtures} record={recordOn()} token={token}>
      <div className="pt-4">
        <Looking name={name}>
          {page ?? <p className="py-8 text-orbit-text">There is nothing at this address on their pages now. It may have closed, or been one they keep private.</p>}
        </Looking>
      </div>
    </MeShell>
  );
}
