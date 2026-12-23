/**
 * Whether a person on a notice can be written to from Orbit, and what kind of
 * message it would be. Pure: the stored records in, an answer out. The
 * opportunity page and the composer both ask here, so a row never offers a
 * message the composer would refuse.
 *
 * Three kinds, by where the match stands:
 *
 *   - **first**: nobody has written yet (New, or Shortlisted). The designed
 *     email with its two answers. Sending marks the person Asked. For someone
 *     with no place on the notice yet, sending shortlists them first, which is
 *     the classic path: confirm, then write.
 *   - **nudge**: asked, no answer. The same email with the follow-up line.
 *     The person stays Asked and the reply clock starts again.
 *   - **reply**: they have answered, or the pursuit is under way. Plain text,
 *     exactly as written. Their status does not change (live map, trap 1).
 *
 * Everything else is refused with a sentence that says why.
 */
import type { OrbitState, StoredTier } from "@/lib/orbit/state";
import type { PursuitStage } from "@/lib/outreach/matches";
import type { RecipientStatus } from "@/lib/outreach/types";

export type WriteMode = "first" | "nudge" | "reply";

export type WriteStanding =
  | { mode: WriteMode; /** A first message to someone with no place on the notice yet: sending shortlists them first. */ shortlists: boolean; blocked: null }
  | { mode: null; shortlists: false; blocked: string };

export type WriteStandingInput = {
  firstName: string;
  tier: StoredTier | null;
  cannotAssess: boolean;
  doNotContact: boolean;
  /** Where the match stands, as `matchState` reads it. */
  state: OrbitState | null;
  /** The person's place on the notice in Outreach, when they have one that was not removed. */
  recipient: { status: RecipientStatus; pursuitStage: PursuitStage | null } | null;
  /** Decisions can be recorded, so someone new can be shortlisted. */
  canDecide: boolean;
};

/** The row's button, and the composer's verb. */
export const WRITE_VERB: Record<WriteMode, string> = { first: "Write", nudge: "Nudge", reply: "Reply" };

const no = (blocked: string): WriteStanding => ({ mode: null, shortlists: false, blocked });
const yes = (mode: WriteMode, shortlists = false): WriteStanding => ({ mode, shortlists, blocked: null });

/** Pure. Can this person be written to about this notice, and how. */
export function writeStanding(i: WriteStandingInput): WriteStanding {
  const who = i.firstName;
  if (i.doNotContact) return no(`${who} is marked do not contact on the profile.`);

  const r = i.recipient;
  if (r) {
    if (r.pursuitStage === "parked") return no(`The pursuit with ${who} is parked. Reopen it in Outreach to write again.`);
    if (r.pursuitStage === "closed") return no(`The pursuit with ${who} is closed. Reopen it in Outreach to write again.`);
    if (r.pursuitStage === "outcome") return no(`An outcome is recorded for ${who} on this notice.`);
    const underWay = r.pursuitStage === "pursuing" || r.pursuitStage === "submitted";
    switch (r.status) {
      case "selected":
        return yes("first");
      case "contacted":
        return yes(underWay ? "reply" : "nudge");
      case "replied_interested":
      case "replied_maybe":
      case "replied_not_now":
        return yes("reply");
      case "declined":
        return no(`${who} answered that this one is not for them.`);
      case "bounced":
        return no(`The last message to ${who} did not arrive. Find a working address first.`);
      default:
        return no(`${who} cannot be written to about this notice from here.`);
    }
  }

  if (i.state === "set_aside") return no(`${who} was set aside for this notice. Bring them back first.`);
  if (i.state === "snoozed") return no(`${who} is snoozed for this notice. Bring them back first.`);
  if (i.tier == null) return no(`Prospera has not read this notice against ${who}’s record, so there is nothing to write from.`);
  if (i.cannotAssess) return no(`The reading for ${who} is incomplete. It has to be completed first.`);
  if (i.tier === "poor") return no(`The assessment ruled ${who} out for this notice.`);
  if (!i.canDecide) return no("Decisions cannot be recorded here yet, so nobody new can be written to.");
  return yes("first", true);
}
