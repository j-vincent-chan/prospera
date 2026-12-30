import type { Metadata } from "next";
import { DecisionScreen, type DecisionStart } from "@/components/orbit/investigator/decision-screen";
import { linkPage } from "@/components/orbit/investigator/link-page";
import { InvalidLink } from "@/components/orbit/investigator/investigator-nav";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { FIXTURE_LINK_TOKEN, fixtureInvestigatorFacts } from "@/lib/orbit/fixtures/investigator";
import { FIXTURES_BANNER, orbitFixtures } from "@/lib/orbit/fixtures/mode";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import { buildInvestigatorPage, isAnswer, type InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { linksV2On } from "@/lib/orbit/investigator/redesign-on";
import { openLink } from "@/lib/orbit/links/open";

export const dynamic = "force-dynamic";
export const generateMetadata = (): Metadata => ({ title: linksV2On() ? "Today · Prospera" : "For you · Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" });

/**
 * /i/<token>: an investigator's own page (spec section 10, plan PR 8).
 *
 * The token is all the server is given. The person comes from the link it
 * resolves to. Opening the page reads and records nothing: an answer needs
 * a press, because mail programs and link scanners open addresses on their
 * own.
 *
 * A token that is malformed, unknown, expired or withdrawn, a caller who
 * has tried too many, and a database without the table all get the same
 * page, with the same status, so the page says nothing about which it was.
 *
 * What reaches the browser is the built page and the token it already has:
 * only what is shown.
 */
export default async function InvestigatorPage({ params, searchParams }: { params: { token: string }; searchParams?: Record<string, string | string[] | undefined> }) {
  if (linksV2On()) return linkPage(params.token, [], searchParams);
  const fixtures = orbitFixtures();
  let facts: InvestigatorFacts | null = null;
  if (fixtures) {
    // A looking aid for fixtures mode only, where no write can produce an answered card.
    const answered = typeof searchParams?.answered === "string" && isAnswer(searchParams.answered) ? searchParams.answered : null;
    // `learned=1` marks the first found card outside the person's work, to look at the order that makes.
    facts = params.token === FIXTURE_LINK_TOKEN ? fixtureInvestigatorFacts({ answered, learned: searchParams?.learned === "1" }) : null;
  } else {
    const opened = await openLink(params.token);
    facts = opened ? await loadInvestigatorFacts(opened.admin, opened.link, isoToday()).catch(() => null) : null;
  }

  if (!facts) return <InvalidLink />;
  // An answer link in the brief names a card and an answer. It opens that card with the answer chosen, and sends nothing.
  const page = buildInvestigatorPage(facts);
  const o = typeof searchParams?.o === "string" ? searchParams.o : null;
  const a = typeof searchParams?.a === "string" && isAnswer(searchParams.a) ? searchParams.a : null;
  const start: DecisionStart | null = o && page.cards.some((c) => c.id === o) ? { cardId: o, answer: a } : null;
  return <DecisionScreen token={params.token} page={page} fixturesNote={fixtures ? FIXTURES_BANNER : null} start={start} />;
}
