import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { z } from "zod";
import { DecisionScreen } from "@/components/orbit/investigator/decision-screen";
import { InvestigatorNav } from "@/components/orbit/investigator/investigator-nav";
import { PursuitsScreen } from "@/components/orbit/investigator/pursuits-screen";
import { ResearchScreen } from "@/components/orbit/investigator/research-screen";
import { ViewAsList } from "@/components/orbit/investigator/view-as-list";
import { getOrbitContext } from "@/lib/orbit/context";
import { fixtureInvestigatorFacts, fixtureResearchFacts } from "@/lib/orbit/fixtures/investigator";
import { FIXTURES_BANNER } from "@/lib/orbit/fixtures/mode";
import { buildInvestigatorPage } from "@/lib/orbit/investigator/model";
import { buildPursuits } from "@/lib/orbit/investigator/pursuits";
import { buildResearch } from "@/lib/orbit/investigator/research";
import { fixtureViewable, isViewable, listViewable, loadFactsAs, loadResearchAs, openViewAs, researchWithoutPrivate, withoutPrivate } from "@/lib/orbit/investigator/view-as";
import { hasInvestigatorView } from "@/lib/orbit/links/account";
import { VIEW_AS_HREF, VIEW_AS_PAGES, viewAsToken } from "@/lib/orbit/links/paths";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Says whose page this is and what is different from what they see. On every page, because the words under it speak to them. */
function Looking({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <div role="note" className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 rounded-[8px] border border-orbit-line bg-orbit-raised px-4 py-2.5 text-[14px] leading-normal text-orbit-text">
        <p className="m-0 min-w-0 flex-[1_1_420px]">
          <b className="font-semibold text-orbit-ink">Viewing as {name}.</b> “You” on this page means them. You can look and not answer. What they keep private is left out, so their own page may be in another order.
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
 * pages as a personal link shows them, for the accounts allowed to look
 * (`investigator/view-as.ts`). Anyone else gets a 404, as if it were not
 * there. Read only, and without what the person keeps private.
 */
export default async function ViewAsPages({ params }: { params: { page?: string[] } }) {
  const context = await getOrbitContext();
  const admin = await openViewAs(context);
  if (!admin && !context.fixtures) notFound();
  const note = context.fixtures ? FIXTURES_BANNER : null;

  const [id, word, ...rest] = params.page ?? [];
  if (!id) {
    const [people, own] = await Promise.all([admin ? listViewable(admin) : fixtureViewable(), hasInvestigatorView(context)]);
    return <ViewAsList people={people} own={own} />;
  }
  const active = word === undefined ? "for-you" : VIEW_AS_PAGES.find((k) => k !== "for-you" && k === word);
  if (!active || rest.length || !z.string().uuid().safeParse(id).success) notFound();
  if (!(admin ? await isViewable(admin, id) : fixtureViewable().some((p) => p.id === id))) notFound();

  const token = viewAsToken(id);
  const person = { investigatorId: id, teamId: context.team.id };

  if (active === "research") {
    const facts = admin ? await loadResearchAs(admin, person, context.today) : researchWithoutPrivate(fixtureResearchFacts());
    if (!facts) notFound();
    return (
      <Looking name={facts.facts.person.name}>
        <InvestigatorNav token={token} active="research" fixturesNote={note} />
        <ResearchScreen token={token} page={buildResearch(facts)} />
      </Looking>
    );
  }

  const facts = admin ? await loadFactsAs(admin, person, context.today) : withoutPrivate(fixtureInvestigatorFacts({ answered: active === "pursuits" ? "interested" : null }));
  if (!facts) notFound();
  return (
    <Looking name={facts.person.name}>
      {active === "pursuits" ? (
        <>
          <InvestigatorNav token={token} active="pursuits" fixturesNote={note} />
          <PursuitsScreen token={token} page={buildPursuits(facts)} />
        </>
      ) : (
        <DecisionScreen token={token} page={buildInvestigatorPage(facts)} fixturesNote={note} />
      )}
    </Looking>
  );
}
