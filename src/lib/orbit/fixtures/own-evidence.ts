/**
 * The invented person's reasons on an invented notice, for fixtures mode and
 * for tests: what `loadOwnEvidence` gives a real person. It is built from the
 * invented reading the office's panel shows for the same pair, through the
 * same rule, so it holds the reasons and nothing else.
 */
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import { FIXTURE_ME } from "@/lib/orbit/fixtures/talk";
import { ownEvidence, type OwnEvidence, type OwnEvidenceRecord } from "@/lib/orbit/investigator/evidence";
import { citedKind } from "@/lib/orbit/opportunity/model";
import { firstNameOf } from "@/lib/orbit/talk/words";

const KIND_WORD = { paper: "Paper", award: "Award", trial: "Trial", record: "Record" } as const;

export function fixtureOwnEvidence(opportunityId: string): OwnEvidence | null {
  const me = fixturePageFacts(opportunityId, { community: null, includeLeads: false })?.people.find((p) => p.id === FIXTURE_ME);
  if (!me?.reading || !me.account) return null;
  const records: Record<string, OwnEvidenceRecord> = {};
  for (const r of [...me.account.records, ...me.account.findings.flatMap((f) => f.records)]) records[r.id] = { title: r.title.trim(), meta: null, kindWord: KIND_WORD[citedKind(r)] };
  return ownEvidence(me.reading.reasons, { name: me.name, first: firstNameOf(me.name) }, records);
}
