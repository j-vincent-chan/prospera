"use server";

/**
 * What the Connections map on an investigator's own pages asks the server
 * for after the page has loaded: the papers behind the pair that was opened.
 * A read. Nothing here writes, sends, or calls a model, and nothing is
 * logged.
 *
 * Who the person is comes from the server and never from the request: the
 * signed-in account's stored row, a personal link's token, or, for an
 * account allowed to look at someone's pages, that allowance checked again
 * here. The pair's first person must then be that person, so these pages
 * show what joins them to someone else and never what joins two others.
 */
import { z } from "zod";
import { loadOwnPairEvidence } from "@/lib/orbit/connections/load";
import type { PairEvidence } from "@/lib/orbit/connections/pair";
import { getOrbitContext } from "@/lib/orbit/context";
import { orbitFixtures } from "@/lib/orbit/fixtures/mode";
import { FIXTURE_ME } from "@/lib/orbit/fixtures/talk";
import { openViewAs, viewableName } from "@/lib/orbit/investigator/view-as";
import { openPages } from "@/lib/orbit/links/open";
import { OWN_ACCOUNT, viewAsId } from "@/lib/orbit/links/paths";
import { TOKEN_SHAPE } from "@/lib/orbit/links/token";
import type { SupabaseClient } from "@supabase/supabase-js";

type Result = { ok: true; evidence: PairEvidence } | { ok: false; error: string };

/** Atlas's ids are short plain words; anything else is not an id. */
const atlasId = z.string().min(1).max(120).regex(/^[\w.:-]+$/);
const input = z.object({ token: z.string().min(1).max(200), first: atlasId, second: atlasId });

const UNREADABLE = "The papers could not be read just now.";

/** The person the pages are of, and a client to read with. Null where the caller may not see those pages. */
async function whose(token: string): Promise<{ admin: SupabaseClient; investigatorId: string } | null> {
  const looked = viewAsId(token);
  if (looked != null) {
    if (!z.string().uuid().safeParse(looked).success) return null;
    try {
      const admin = await openViewAs(await getOrbitContext());
      return admin && (await viewableName(admin, looked)) ? { admin, investigatorId: looked } : null;
    } catch {
      // Not signed in, or not on a team with Orbit.
      return null;
    }
  }
  if (token !== OWN_ACCOUNT && !TOKEN_SHAPE.test(token)) return null;
  const opened = await openPages(token);
  return opened ? { admin: opened.admin, investigatorId: opened.link.investigatorId } : null;
}

export async function loadOwnPairEvidenceAction(raw: z.input<typeof input>): Promise<Result> {
  const parsed = input.safeParse(raw);
  if (!parsed.success || parsed.data.first === parsed.data.second) return { ok: false, error: UNREADABLE };
  const { token, first, second } = parsed.data;
  if (orbitFixtures()) {
    const evidence = await loadOwnPairEvidence(null, FIXTURE_ME, first, second);
    return evidence ? { ok: true, evidence } : { ok: false, error: UNREADABLE };
  }
  const person = await whose(token);
  if (!person) return { ok: false, error: UNREADABLE };
  const evidence = await loadOwnPairEvidence(person.admin, person.investigatorId, first, second);
  return evidence ? { ok: true, evidence } : { ok: false, error: UNREADABLE };
}
