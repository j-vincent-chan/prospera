/**
 * What an NSF program page says about whether proposals are being accepted.
 * Pure: HTML in, a reading out.
 *
 * Grants.gov keeps an NSF notice "posted", with its next annual deadline,
 * after NSF has withdrawn the solicitation to rewrite it. NSF's own program
 * page is the only place that says so. Measured on all 114 open NSF notices on
 * 2026-12-24: every page that carries a due-dates block prints one of four
 * things in it, so that block is what is read:
 *
 *   Upcoming due dates                                         (80 pages)
 *   No upcoming due dates · Program 25-502 is currently waiting for a new publication.
 *   No upcoming due dates · Program 24-527 is not currently accepting proposals.
 *   Program status: Archived · Program 24-540 was archived.
 *
 * The rest of the page is never searched for these words: an alert or a
 * related program can say "not accepting proposals" about something else. The
 * "Status:" heading at the top is the second place looked at, for a page with
 * no block. Anything else is `unknown`, which changes nothing.
 */
import { isNsfUrl } from "@/lib/ingestion/announcement/adapters/nsf-solicitation";

export type NsfPageStatus = "open" | "waiting" | "not_accepting" | "archived" | "unknown";

export type NsfPageReading = {
  status: NsfPageStatus;
  /** The solicitation the page links as its current guidelines (`26-521`), when it names one. */
  guidelines: string | null;
};

const DUE_BLOCK = /program-due-dates__title[^>]*>([\s\S]*?)<div[^>]*program-due-dates__items/i;
const HERO_BLOCK = /<div[^>]*hero__program-application-details"[^>]*>([\s\S]*?)<\/div>/i;

function plain(html: string | undefined): string {
  return (html ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function statusIn(text: string): NsfPageStatus {
  if (/\bwaiting for (a )?new publication\b/i.test(text)) return "waiting";
  if (/\bnot (currently )?accepting proposals\b/i.test(text)) return "not_accepting";
  if (/\bstatus:\s*archived\b|\bwas archived\b/i.test(text)) return "archived";
  if (/^upcoming due dates\b/i.test(text)) return "open";
  return "unknown";
}

export function readNsfProgramPage(html: string): NsfPageReading {
  const due = plain(DUE_BLOCK.exec(html)?.[1]);
  const hero = plain(HERO_BLOCK.exec(html)?.[1]);
  const fromDue = statusIn(due);
  return {
    status: fromDue === "unknown" ? statusIn(hero) : fromDue,
    guidelines: /\bView guidelines\s+NSF\s*(\d{2}-\d{3})\b/i.exec(hero)?.[1] ?? null,
  };
}

/**
 * The program page behind a stored NSF link: the link itself without its
 * `/nsf25-502/solicitation` tail. A numeric segment before the tail is kept,
 * because it can name one program among several under the same slug. Null for a
 * link that is not NSF's.
 */
export function nsfProgramPageUrl(stored: string | null | undefined): string | null {
  const value = stored?.trim();
  if (!value || !isNsfUrl(value)) return null;
  const url = new URL(value);
  url.protocol = "https:";
  url.hash = "";
  url.pathname = url.pathname.replace(/\/(?:nsf|pd)\d{2}-[0-9a-z]+(?:\/solicitation)?\/?$/i, "");
  return url.toString();
}

/** Every finding this check stores starts with these words. It is how the check knows its own findings from a person's. */
export const NSF_PAGE_REASON_PREFIX = "NSF's page ";

export type NsfFinding = { finding: "closed" | "review"; reason: string };

/** Whether `current` is a later solicitation than `listed`. Both must be solicitation numbers (`YY-NNN`): a program description (`PD-26-366Y`) can sit under a shared solicitation without being replaced by it. */
function isNewerSolicitation(current: string | null, listed: string | null): boolean {
  const shape = /^\d{2}-\d{3}$/;
  if (!current || !listed || !shape.test(current) || !shape.test(listed)) return false;
  const year = (n: string) => (Number(n.slice(0, 2)) >= 90 ? 1900 : 2000) + Number(n.slice(0, 2));
  return year(current) !== year(listed) ? year(current) > year(listed) : current > listed;
}

/** What a reading means for one listed notice. `open` clears an earlier finding of this check; `unknown` leaves everything as it is. */
export function findingFor(reading: NsfPageReading, opportunityNumber: string | null): NsfFinding | "open" | "unknown" {
  switch (reading.status) {
    case "waiting":
      return { finding: "closed", reason: `${NSF_PAGE_REASON_PREFIX}says it is waiting for a new publication` };
    case "not_accepting":
      return { finding: "closed", reason: `${NSF_PAGE_REASON_PREFIX}says it is not accepting proposals` };
    case "archived":
      return { finding: "closed", reason: `${NSF_PAGE_REASON_PREFIX}says the program is archived` };
    case "open":
      return isNewerSolicitation(reading.guidelines, opportunityNumber?.trim() ?? null)
        ? { finding: "review", reason: `${NSF_PAGE_REASON_PREFIX}now links newer guidelines, NSF ${reading.guidelines}` }
        : "open";
    default:
      return "unknown";
  }
}
