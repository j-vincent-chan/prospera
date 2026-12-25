/**
 * NIH parent announcements. Pure.
 *
 * A parent announcement is the standing notice for an award type as a whole:
 * "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)". It
 * has no subject of its own, so the assessments recommend nobody for one
 * (the stored route is "Parent only"), and before this file such a notice
 * showed on no screen that starts from people.
 *
 * The owner asked (2026-12-24) for them to show on Today's strip, under
 * Dates and on their own pages all the same, with no prompt to write to
 * anyone. This is that exception. It changes nothing about who is
 * recommended: the rule that keeps parents out of recommendations is the
 * assessments' own and is left as it is.
 *
 * The test is the notice's stored scope (`announcement_scope`), the same
 * answer the stored results use (`fit_v3_results.is_parent`). A record with
 * no stored scope at all (a fixture, a hand-built record) is read by the
 * sponsor's designation in its title: "(Parent", or "(Type 2 Parent". See
 * `announcement-scope.ts` for how the stored answer is reached.
 */
import { isParentScope, type AnnouncementScope } from "@/lib/funding-opportunities/announcement-scope";

export function isParentAnnouncement(title: string | null | undefined, scope?: AnnouncementScope | null): boolean {
  return isParentScope({ title, scope });
}

/** Named among a notice's kinds wherever they are listed, so a notice with nobody recommended reads as a parent and not as a poor match. */
export const PARENT_KIND = "Parent announcement";

/** Said wherever parent announcements are listed. */
export const PARENT_NOTE = "Open to any investigator whose work suits the award type. Prospera recommends nobody for a parent announcement, so there is nobody to write to from here.";

/** Said on a parent announcement's own page, where the list of people would be. */
export const PARENT_PAGE = { heading: "A parent announcement", note: "This notice covers an award type as a whole, not a subject, so it is open to any investigator whose work suits it. Prospera recommends nobody for a parent announcement, and nobody is listed here." } as const;
